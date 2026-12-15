import { isDecisionArm } from './rounds.mts'
import type { StoryPostAgentResult } from '@agents/story-post'
import { MODEL_PRICES } from '@modules/model-providers/pricing-table'
import type { BilledModelResponse } from '@vouchington/ai/providers'
import { getUsageCostMicrounits } from '@vouchington/ai/usage'
import { recordAiUsage } from '@services/ai-usage/record'
import { checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { finishEvalAttempt, safeGradeEvalAttempt, type AttemptInput } from './execution.mts'
import type { EvalSnapshot } from './render.mts'
import {
  evaluateStoryPostDeterministic,
  type StoryPostDeterministicResult,
} from './story-post-deterministic.mts'

export type UsageWriter = typeof recordAiUsage

// A crash after the ledger commit replays the same response ID. The ledger claims
// that ID and inserts usage atomically, so clearing it can wait for the next checkpoint.
export async function flushUsage(job: EvalJob, record: UsageWriter = recordAiUsage) {
  const p = job.progress
  const bill = p.pendingUsage
  if (!bill) return
  await record({
    ...bill,
    createdAt: new Date(bill.receivedAt),
    replayResponseId: bill.responseId,
    agentSlug: bill.agentSlug ?? (p.keyId === null ? 'eval' : 'eval-byo'),
    communityId: job.community_id,
    promptVersionId: bill.promptVersionId,
    resolvedModel: bill.resolvedModel,
  })
  p.pendingUsage = undefined
}

// Unlike a batch receipt, a synchronous response cannot be retrieved again.
// Persist the attempt and only the billing fields before any ledger I/O.
export async function saveRunnerAttempt(job: EvalJob, input: AttemptInput, record?: UsageWriter) {
  const p = job.progress
  if (p.keyId === null && !p.pilot && !isDecisionArm(p.arms[p.armIndex]!)) {
    const attempt = await finishEvalAttempt(input)
    p.attempts.push(attempt)
    return attempt
  }
  const attempt = safeGradeEvalAttempt(input)
  p.attempts.push(attempt)
  p.phase = 'ready'
  const billed = 'result' in input.result ? input.result.result : input.result.billed
  if (billed) {
    const { responseId, provider, model, serviceTier, transport, usage } = billed
    p.pendingUsage = {
      responseId,
      provider,
      model,
      serviceTier,
      transport,
      usage,
      receivedAt: new Date().toISOString(),
    }
    // Deletion or a newer claim fences progress, not an already incurred charge.
    // Even if the checkpoint fails, try the idempotent ledger before leaving.
    try {
      if (!(await checkpointEvalJob(job, 600))) return
    } finally {
      await flushUsage(job, record)
    }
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
      replayResponseId: billed.responseId,
      agentSlug: 'eval',
      communityId: input.communityId,
    })
    return true
  }

  p.phase = 'judging'
  const { responseId, provider, model, serviceTier, transport, usage } = billed
  p.pendingUsage = {
    responseId,
    provider,
    model,
    serviceTier,
    transport,
    usage,
    receivedAt: new Date().toISOString(),
    agentSlug: 'eval',
  }
  try {
    return await checkpointEvalJob(job, 600)
  } finally {
    await flushUsage(job, record)
  }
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
