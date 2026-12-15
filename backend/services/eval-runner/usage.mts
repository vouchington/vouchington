import { isDecisionArm } from './rounds.mts'
import type { StoryPostAgentResult } from '@agents/story-post'
import { MODEL_PRICES } from '@modules/model-providers/pricing-table'
import type { BilledModelResponse } from '@vouchington/ai/providers'
import { getUsageCostMicrounits } from '@vouchington/ai/usage'
import { beginTransaction, type QueryExecutor } from '@data-stores/psql'
import { recordAiUsage } from '@services/ai-usage/record'
import { checkpointEvalJob, evalRequesterDeleted, type EvalJob } from '@services/evals/job-store'
import { finishEvalAttempt, safeGradeEvalAttempt, type AttemptInput } from './execution.mts'
import type { EvalSnapshot } from './render.mts'
import type { StoryPostDeterministicResult } from './story-post-deterministic.mts'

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

async function postCharges(job: EvalJob, record: UsageWriter, query: QueryExecutor) {
  /* oxlint-disable no-await-in-loop -- one transaction connection for the bounded receipt */
  for (const bill of job.progress.pendingUsage ?? []) {
    await record(
      {
        ...bill,
        createdAt: new Date(bill.receivedAt),
        agentSlug: bill.agentSlug ?? (job.progress.keyId === null ? 'eval' : 'eval-byo'),
        communityId: job.community_id,
      },
      query,
    )
  }
  /* oxlint-enable no-await-in-loop */
}

export async function flushUsage(
  job: EvalJob,
  record: UsageWriter = recordAiUsage,
  mode: 'checkpoint' | 'charges-only' = 'checkpoint',
) {
  const p = job.progress
  if (!p.pendingUsage?.length) return true
  await using query = await beginTransaction()
  let saved = false
  if (mode === 'checkpoint') {
    const cleared = { ...job, progress: { ...p, pendingUsage: undefined } }
    saved = await checkpointEvalJob(cleared, 600, { query })
    if (!saved && !(await evalRequesterDeleted(job, query))) return false
  }
  await postCharges(job, record, query)
  await query.commit()
  p.pendingUsage = undefined
  return saved
}

export async function checkpointPaidAttempt(
  job: EvalJob,
  source: 'synchronous' | 'batch',
  record: UsageWriter = recordAiUsage,
  settle?: () => Promise<void>,
) {
  let saved: boolean
  try {
    saved = await checkpointEvalJob(job, 600)
  } catch (err) {
    // The checkpoint acknowledgement may have been lost. Commit the result
    // and charges together under the same revision before propagating the error.
    if (await flushUsage(job, record)) await settle?.()
    throw err
  }
  if (saved) {
    await settle?.()
    return flushUsage(job, record)
  }
  // A deleted requester has no job to recover the receipt. A newer worker
  // still owns its batch, but cannot recover an in-flight synchronous response.
  if (source === 'synchronous' || (await evalRequesterDeleted(job))) {
    // A failed insert rolls back the whole receipt and propagates the error.
    // Without a saved checkpoint the job cannot retry these charges.
    await flushUsage(job, record, 'charges-only')
    await settle?.()
  }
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
    if (!(await checkpointPaidAttempt(job, 'synchronous', record))) return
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
  return checkpointPaidAttempt(job, 'synchronous', record)
}

export function checkpointGradedBatch(job: EvalJob, writer?: UsageWriter) {
  const p = job.progress
  p.phase = p.pendingJudge?.length ? 'judging' : 'graded'
  return checkpointPaidAttempt(job, 'batch', writer)
}
