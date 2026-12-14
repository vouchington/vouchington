import { dispatch, type Dependencies } from './dispatch.mts'
import type { JsonBatchResult } from '@modules/model-providers'
import { recoverVertexReceipt, evalProvider } from './provider.mts'
import { personalModels } from '@services/evals/provider-keys'
import {
  checkpointImmediateStep,
  advanceRound,
  closeRefusedJob,
  loadCases,
  publish,
} from './history.mts'
import { assertDailySpendCapNotBreached } from '@services/ai-usage/spend-cap-guard'
import { authorizeEvalSet } from '@services/evals/authorization'
import { claimEvalJob, checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import {
  type reportFailure,
  reconcileRefusal,
  unavailableReceipt,
  isAdmissionFailure,
} from './failures.mts'
import assert from 'http-assert'
import { nextStep, planRequests } from './rounds.mts'
import { loadPrompts } from '@services/evals/admission-classifiers'
import { loadJudgePrompt } from '@services/evals/judge-prompt'
import { classifierEvalContext, prepareBatchItems } from './execution.mts'
import { evaluateStoryPostDeterministic } from './story-post-deterministic.mts'
import { judgePendingAttempts } from './story-post-judge.mts'

import { flushUsage, savePendingJudgeAttempt, saveRunnerAttempt } from './usage.mts'
import { scoreDecisions } from './synchronous.mts'

async function advance(job: EvalJob, deps: Dependencies) {
  const p = job.progress
  const actor = job.requested_by_id
  const set = await authorizeEvalSet(actor, job.eval_set_id)
  const arm = p.arms[p.armIndex]!
  const [prompt] = await loadPrompts(set.classifier_id, [arm.prompt_version_id])
  assert(
    prompt &&
      (p.keyId === null
        ? prompt.model === arm.model && prompt.provider === arm.provider
        : arm.provider !== 'typesafe' && personalModels[arm.provider] === arm.model),
    409,
    'Eval prompt changed',
  )
  const judgePrompt = p.judge ? await loadJudgePrompt(p.judge.prompt_version_id) : undefined
  assert(
    !p.judge ||
      (judgePrompt &&
        judgePrompt.provider === p.judge.provider &&
        judgePrompt.model === p.judge.model),
    409,
    'Eval judge prompt changed',
  )
  const selection = { provider: prompt.provider, model: prompt.model }
  const cases = await loadCases(job)
  if (p.pendingJudge?.length) {
    if (await judgePendingAttempts(job, judgePrompt!, cases, deps)) await advanceRound(job, cases)
    return
  }
  if (p.phase === 'graded') return advanceRound(job, cases)
  if (p.pilot && p.attempts.length) return publish(job)
  const planned = planRequests(p, cases)
  if (p.keyId !== null || arm.is_production_equivalent) {
    if (await scoreDecisions(job, prompt, planned, deps)) await advanceRound(job, cases)
    return
  }
  const { requests, items } = await prepareBatchItems(prompt, actor, cases, planned)
  let results = new Map<string, JsonBatchResult<unknown>>()
  let failure: ReturnType<typeof reportFailure> | undefined
  if (p.phase === 'polling') {
    const receipt = arm.provider_batch_ids.at(-1)!
    const polled = await (
      deps.poll
        ? deps.poll(selection, receipt, items)
        : evalProvider(job, arm, selection).poll(receipt, items)
    ).catch(unavailableReceipt)
    if (polled === null) {
      await checkpointEvalJob(job, 60)
      return
    }
    if (polled === undefined) p.refusal = 'receipt_unavailable'
    else results = polled
    if (p.pending) p.pending[arm.prompt_version_id] = []
  } else if (p.phase === 'ready' && items.length) {
    if (await (deps.checkCap ?? assertDailySpendCapNotBreached)('eval')) {
      for (const { snapshot, ordinal } of planned)
        p.attempts.push({
          prompt_version_id: arm.prompt_version_id,
          eval_case_id: snapshot.id,
          attempt_number: ordinal,
          cost_microunits: 0,
          passed: null,
          error_kind: 'spend_cap',
          raw_output: null,
          candidate_scores: {},
          grader_detail: null,
        })
      // Reconcile any already submitted arms before closing a capped comparison.
      const next = nextStep(p, cases)
      if (next) await checkpointImmediateStep({ ...job, progress: next })
      else await publish(job)
      return
    }
    const dispatched = await dispatch(job, deps, selection, { items, requests }, planned, results)
    if (dispatched === null) return
    failure = dispatched
    if (arm.provider_batch_ids.length === p.round) {
      const progress = nextStep(p, cases) ?? p
      if (progress.phase === 'ready') await checkpointImmediateStep({ ...job, progress })
      else await checkpointEvalJob({ ...job, progress }, 60)
      return
    }
  }
  const { primitive, bounds } = classifierEvalContext(arm, prompt)
  /* oxlint-disable no-await-in-loop -- bound usage writes to one connection at a time */
  for (const { snapshot, ordinal, id } of planned) {
    const entryResult: JsonBatchResult<unknown> = results.get(id) ?? {
      error: requests.has(snapshot.id) ? 'provider' : 'invalid_output',
    }
    let runnerResult = entryResult
    if (snapshot.grader_kind === 'story_post' && 'result' in entryResult) {
      let deterministic: ReturnType<typeof evaluateStoryPostDeterministic> | undefined
      try {
        deterministic = evaluateStoryPostDeterministic(snapshot, entryResult.result.output)
      } catch (err) {
        if (!(err instanceof TypeError || err instanceof RangeError)) throw err
        runnerResult = { error: 'invalid_output', billed: entryResult.result }
      }
      if (deterministic?.passed) {
        // no-mistakes-disable-next-line query-reached-per-item: each billed response has an independent idempotent usage claim, serialized within the bounded case and attempt limits
        const recorded = await savePendingJudgeAttempt(
          job,
          {
            snapshot,
            promptVersionId: arm.prompt_version_id,
            attemptNumber: ordinal,
            communityId: set.community_id,
            deterministic,
            billed: { ...entryResult.result, output: deterministic.output },
          },
          deps.recordUsage,
        )
        if (!recorded) return
        continue
      }
    }
    // no-mistakes-disable-next-line query-reached-per-item: each billed response has an independent idempotent usage claim, serialized within the bounded case and attempt limits
    const saved = await saveRunnerAttempt(
      job,
      {
        snapshot,
        promptVersionId: arm.prompt_version_id,
        attemptNumber: ordinal,
        communityId: set.community_id,
        byo: false,
        primitive,
        bounds,
        detail: p.refusal ? { reason: p.refusal } : requests.has(snapshot.id) ? failure : undefined,
        result: runnerResult,
      },
      deps.recordUsage,
    )
    if (!saved) return
  }
  /* oxlint-enable no-await-in-loop */
  if (p.pendingJudge?.length) {
    p.phase = 'judging'
    if (!(await checkpointEvalJob(job, 600))) return
    if (await judgePendingAttempts(job, judgePrompt!, cases, deps)) await advanceRound(job, cases)
    return
  }
  return advanceRound(job, cases)
}

export async function processEvalJob(id: string, deps: Dependencies = {}) {
  const job = await claimEvalJob(id)
  if (!job) return
  const p = job.progress
  await flushUsage(job, deps.recordUsage)
  if (!(await recoverVertexReceipt(job))) return
  if (!p.refusal) {
    try {
      assert(!job.timed_out, 408, 'Eval deadline exceeded')
      return await advance(job, deps)
    } catch (err) {
      // Only local admission failures are permanent. SDK and database errors
      // remain retryable and must not be mistaken for an authorization refusal.
      if (p.pendingUsage || !isAdmissionFailure(err)) throw err
      p.refusal = err.message
    }
  }
  if (!(await reconcileRefusal(job, deps.poll))) return
  await closeRefusedJob(job)
}
