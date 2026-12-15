import { isDecisionArm } from './rounds.mts'
import type { StoryPostAgentResult } from '@agents/story-post'
import { MODEL_PRICES } from '@modules/model-providers/pricing-table'
import type { BilledModelResponse } from '@vouchington/ai/providers'
import { getUsageCostMicrounits } from '@vouchington/ai/usage'
import { beginTransaction } from '@data-stores/psql'
import { recordAiUsage } from '@services/ai-usage/record'
import { checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { finishEvalAttempt, safeGradeEvalAttempt, type AttemptInput } from './execution.mts'
import type { EvalSnapshot } from './render.mts'
import {
  evaluateStoryPostDeterministic,
  type StoryPostDeterministicResult,
} from './story-post-deterministic.mts'

export type UsageWriter = typeof recordAiUsage

// Retain only billing fields. A completed batch must never be polled again
// just because posting its usage or publishing the run failed.
export function collectBatchUsage(job: EvalJob): UsageWriter {
  const p = job.progress
  return async ({ provider, model, serviceTier, transport, usage }) => {
    p.pendingUsage ??= []
    p.pendingUsage.push({
      provider,
      model,
      serviceTier,
      transport,
      usage,
      receivedAt: new Date().toISOString(),
    })
  }
}

export async function flushUsage(job: EvalJob, record: UsageWriter = recordAiUsage) {
  const p = job.progress
  const bills = p.pendingUsage
  if (!bills?.length) return true
  const cleared = { ...job, progress: { ...p, pendingUsage: undefined } }
  await using query = await beginTransaction()
  if (!(await checkpointEvalJob(cleared, 600, { query }))) return false
  /* oxlint-disable no-await-in-loop -- one transaction connection for the bounded receipt */
  for (const bill of bills) {
    // no-mistakes-disable-next-line query-reached-per-item: each physical request has an independent usage row
    await record(
      {
        ...bill,
        createdAt: new Date(bill.receivedAt),
        agentSlug: bill.agentSlug ?? (p.keyId === null ? 'eval' : 'eval-byo'),
        communityId: job.community_id,
      },
      query,
    )
  }
  /* oxlint-enable no-await-in-loop */
  await query.commit()
  p.pendingUsage = undefined
  return true
}

export async function checkpointPaidAttempt(job: EvalJob, record: UsageWriter = recordAiUsage) {
  if (await checkpointEvalJob(job, 600)) return flushUsage(job, record)
  // Deletion during a synchronous call leaves no job to recover the charge.
  const bill = job.progress.pendingUsage?.[0]
  if (bill)
    await record({
      ...bill,
      createdAt: new Date(bill.receivedAt),
      agentSlug: bill.agentSlug ?? (job.progress.keyId === null ? 'eval' : 'eval-byo'),
      communityId: job.community_id,
    })
  return false
}

// Unlike a batch receipt, a synchronous response cannot be retrieved again.
// Persist the attempt and only the billing fields before any ledger I/O.
export async function saveRunnerAttempt(job: EvalJob, input: AttemptInput, record?: UsageWriter) {
  const p = job.progress
  if (p.keyId === null && !p.pilot && !isDecisionArm(p.arms[p.armIndex]!)) {
    const attempt = await finishEvalAttempt(input, record)
    p.attempts.push(attempt)
    return attempt
  }
  const attempt = safeGradeEvalAttempt(input)
  p.attempts.push(attempt)
  p.phase = 'ready'
  const billed = 'result' in input.result ? input.result.result : input.result.billed
  if (billed) {
    const { provider, model, serviceTier, transport, usage } = billed
    p.pendingUsage = [
      {
        provider,
        model,
        serviceTier,
        transport,
        usage,
        receivedAt: new Date().toISOString(),
      },
    ]
    if (!(await checkpointPaidAttempt(job, record))) return
  }
  return attempt
}

export async function savePendingJudgeAttempt(
  job: EvalJob,
  input: {
    snapshot: EvalSnapshot
    promptVersionId: string
    attemptNumber: number
    communityId: string | null
    deterministic: StoryPostDeterministicResult
    billed: BilledModelResponse & { output: StoryPostAgentResult }
  },
  record: UsageWriter = recordAiUsage,
): Promise<boolean> {
  const p = job.progress
  const { billed, deterministic } = input
  const cost = getUsageCostMicrounits(billed, MODEL_PRICES)
  const { checks, metrics } = deterministic
  p.pendingJudge ??= []
  p.pendingJudge.push({
    prompt_version_id: input.promptVersionId,
    eval_case_id: input.snapshot.id,
    attempt_number: input.attemptNumber,
    raw_output: deterministic.output,
    cost_microunits: cost ?? 0,
    unpriced: cost === null,
    deterministic: { checks, metrics },
    judgeCostMicrounits: 0,
    judgeUnpriced: false,
    votes: [],
  })

  if (p.keyId === null && !p.pilot && !isDecisionArm(p.arms[p.armIndex]!)) {
    await record({
      ...billed,
      agentSlug: 'eval',
      communityId: input.communityId,
    })
    return true
  }

  p.phase = 'judging'
  const { provider, model, serviceTier, transport, usage } = billed
  p.pendingUsage = [
    {
      provider,
      model,
      serviceTier,
      transport,
      usage,
      receivedAt: new Date().toISOString(),
      agentSlug: 'eval',
    },
  ]
  return checkpointPaidAttempt(job, record)
}

export async function saveBatchAttemptResult(
  job: EvalJob,
  input: AttemptInput,
  record?: UsageWriter,
) {
  let runnerResult = input.result
  if (input.snapshot.grader_kind === 'story_post' && 'result' in input.result) {
    let deterministic: StoryPostDeterministicResult | undefined
    try {
      deterministic = evaluateStoryPostDeterministic(input.snapshot, input.result.result.output)
    } catch (err) {
      if (!(err instanceof TypeError || err instanceof RangeError)) throw err
      runnerResult = { error: 'invalid_output', billed: input.result.result }
    }
    if (deterministic?.passed) {
      return savePendingJudgeAttempt(
        job,
        {
          snapshot: input.snapshot,
          promptVersionId: input.promptVersionId,
          attemptNumber: input.attemptNumber,
          communityId: input.communityId,
          deterministic,
          billed: { ...input.result.result, output: deterministic.output },
        },
        record,
      )
    }
  }
  return Boolean(await saveRunnerAttempt(job, { ...input, result: runnerResult }, record))
}
