import { createBackgroundResponseSession } from '@agents/_shared/record-response-background-hooks'
import { assertGeminiEnabled } from '@services/ai-usage/gemini-rollout'
import { assertDailySpendCapNotBreached } from '@services/ai-usage/spend-cap-guard'
import { getEvalConfig } from '@services/evals/config'
import {
  checkpointEvalJob,
  type EvalJob,
  type PendingJudgeAttempt,
} from '@services/evals/job-store'
import type { LoadedJudgePrompt } from '@services/evals/judge-prompt'
import { createJsonProvider, type JsonBatchResult } from '@modules/model-providers'
import { MODEL_PRICES } from '@modules/model-providers/pricing-table'
import { getUsageCostMicrounits } from '@vouchington/ai/usage'
import type { Dependencies } from './dispatch.mts'
import { evalPilotFailure } from './execution.mts'
import { reportFailure } from './failures.mts'
import { advanceRound, checkpointImmediateStep } from './history.mts'
import type { EvalSnapshot } from './render.mts'
import { decideStoryPostJudgeVotes } from './story-post.mts'
import {
  applyJudgeVote,
  finalizeCappedPending,
  finalizePendingAttempt,
  toJudgeVote,
} from './story-post-judge-votes.mts'
import { loadActiveJudgePrompt, prepareStoryPostJudgeRequest } from './story-post-requests.mts'
import { flushUsage } from './usage.mts'

/** Grade pending story-post generations via a majority of 3 judge votes, stopping early once 2 agree. */
export async function judgePendingAttempts(
  job: EvalJob,
  judgePrompt: LoadedJudgePrompt,
  cases: EvalSnapshot[],
  deps: Dependencies,
): Promise<boolean> {
  const p = job.progress
  if (!p.pendingJudge) p.pendingJudge = []
  if (!p.pendingJudge.length) {
    p.phase = 'graded'
    return true
  }
  const caseById = new Map(cases.map(snapshot => [snapshot.id, snapshot]))
  const judgeSelection = { provider: judgePrompt.provider, model: judgePrompt.model }
  const { decisionsPageSize, pilotTimeoutSeconds } = getEvalConfig()
  let count = 0

  /* oxlint-disable no-await-in-loop -- serialize judge votes, checkpointing each paid call against replay */
  while (p.pendingJudge.length > 0) {
    const [item, ...rest]: PendingJudgeAttempt[] = p.pendingJudge
    if (!item) break
    if (p.phase === 'submitting') {
      const outcome = applyJudgeVote(item, rest, {
        vote: item.votes.length + 1,
        passed: null,
        error_kind: 'provider',
        detail: { stage: 'judge', code: 'replayed_fenced_call' },
      })
      p.pendingJudge = outcome.pendingJudge
      if (outcome.finalized) p.attempts = [...p.attempts, outcome.finalized]
      p.phase = p.pendingJudge.length ? 'judging' : 'graded'
      // no-mistakes-disable-next-line query-reached-per-item: fence replayed judge attempt before continuing
      if (!(await checkpointEvalJob(job, 600))) return false
      continue
    }
    const existingDecision = decideStoryPostJudgeVotes(item.votes)
    if (existingDecision.status !== 'continue') {
      p.pendingJudge = rest
      p.attempts = [...p.attempts, finalizePendingAttempt(item, existingDecision)]
      continue
    }
    if (count >= decisionsPageSize) {
      p.phase = 'judging'
      // no-mistakes-disable-next-line query-reached-per-item: one checkpoint per page, immediately followed by return
      await checkpointImmediateStep(job)
      return false
    }
    if (await (deps.checkCap ?? assertDailySpendCapNotBreached)('eval')) {
      p.attempts = [...p.attempts, ...finalizeCappedPending(p.pendingJudge)]
      p.pendingJudge = []
      p.phase = 'graded'
      return true
    }
    const snapshot = caseById.get(item.eval_case_id)
    if (!snapshot) {
      p.pendingJudge = rest
      p.attempts = [
        ...p.attempts,
        finalizePendingAttempt(item, {
          ...existingDecision,
          status: 'failed',
          error_kind: 'grader',
          stoppedEarly: true,
        }),
      ]
      continue
    }
    const request = await prepareStoryPostJudgeRequest(
      judgePrompt,
      snapshot,
      item.raw_output,
      job.requested_by_id,
    )
    p.phase = 'submitting'
    // no-mistakes-disable-next-line query-reached-per-item: fence each paid judge vote before provider dispatch
    if (!(await checkpointEvalJob(job, 600))) return false
    const signal = AbortSignal.timeout(p.pilot ? pilotTimeoutSeconds * 1000 : 30_000)
    const bgSession =
      !deps.judge && judgeSelection.provider === 'openai'
        ? createBackgroundResponseSession({
            agentSlug: 'eval-judge',
            promptVersionId: judgePrompt.id,
            resolvedModel: judgePrompt.model,
            communityId: job.community_id,
            postId: null,
            createdAt: new Date(),
          })
        : undefined
    let result: JsonBatchResult<unknown>
    let detail: ReturnType<typeof reportFailure> | undefined
    count++
    try {
      if (deps.judge) {
        result = { result: await deps.judge(judgeSelection, request, { signal }) }
      } else {
        if (judgeSelection.provider === 'gemini') await assertGeminiEnabled()
        const invoke = () => createJsonProvider(judgeSelection).generate(request, { signal })
        result = { result: await (bgSession ? bgSession.run(invoke) : invoke()) }
      }
    } catch (err) {
      detail = reportFailure(job, 'judge', err)
      result = evalPilotFailure(err, signal)
    }
    const billed = 'result' in result ? result.result : result.billed
    const voteCost = billed ? getUsageCostMicrounits(billed, MODEL_PRICES) : 0
    const microunits = voteCost ?? 0
    const outcome = applyJudgeVote(
      item,
      rest,
      toJudgeVote(item.votes.length + 1, result, detail),
      microunits,
      voteCost === null,
    )
    p.judgeCostMicrounits = (p.judgeCostMicrounits ?? 0) + microunits
    p.pendingJudge = outcome.pendingJudge
    if (outcome.finalized) p.attempts = [...p.attempts, outcome.finalized]
    p.phase = p.pendingJudge.length ? 'judging' : 'graded'
    if (billed) {
      p.pendingUsage = {
        responseId: billed.responseId,
        provider: billed.provider,
        model: billed.model,
        serviceTier: billed.serviceTier,
        transport: billed.transport,
        usage: billed.usage,
        receivedAt: new Date().toISOString(),
        agentSlug: 'eval-judge',
        promptVersionId: judgePrompt.id,
        resolvedModel: judgePrompt.model,
      }
    }
    try {
      // no-mistakes-disable-next-line query-reached-per-item: persist each judge vote and pending usage before flushing ledger
      if (!(await checkpointEvalJob(job, 600))) return false
    } finally {
      if (billed) {
        await flushUsage(job, deps.recordUsage)
        await bgSession?.settle()
      }
    }
  }
  /* oxlint-enable no-await-in-loop */
  p.phase = 'graded'
  return true
}

/** Resume, start, or advance round after story-post judging; returns true if handled. */
export async function handleStoryPostJudge(
  job: EvalJob,
  cases: Parameters<typeof advanceRound>[1],
  deps: Dependencies,
  start = false,
): Promise<boolean> {
  const p = job.progress
  if (!p.pendingJudge?.length) {
    if (start || p.phase !== 'graded') return false
    await advanceRound(job, cases)
    return true
  }
  if (start) {
    p.phase = 'judging'
    if (!(await checkpointEvalJob(job, 600))) return true
  }
  const judgePrompt = await loadActiveJudgePrompt(p.judge)
  if (await judgePendingAttempts(job, judgePrompt!, cases, deps)) await advanceRound(job, cases)
  return true
}
