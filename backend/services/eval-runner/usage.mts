import { isStructuredDecisionError } from '@vouchington/ai/structured-decisions'
import { recordAiUsage } from '@services/ai-usage/record'
import { checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { finishEvalAttempt, gradeEvalAttempt, type AttemptInput } from './execution.mts'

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
    agentSlug: p.keyId === null ? 'eval' : 'eval-byo',
    communityId: job.community_id,
  })
  p.pendingUsage = undefined
}

function gradeSynchronousAttempt(input: AttemptInput) {
  try {
    return gradeEvalAttempt(input)
  } catch (err) {
    if (
      !('result' in input.result) ||
      !(err instanceof TypeError || err instanceof RangeError || isStructuredDecisionError(err))
    )
      throw err
    // A response that cannot be graded is still billable. Keep no malformed output.
    return gradeEvalAttempt({
      ...input,
      result: { error: 'invalid_output', billed: input.result.result },
    })
  }
}

// Unlike a batch receipt, a synchronous response cannot be retrieved again.
// Persist the attempt and only the billing fields before any ledger I/O.
export async function saveRunnerAttempt(job: EvalJob, input: AttemptInput, record?: UsageWriter) {
  const p = job.progress
  if (p.keyId === null && !p.pilot && !p.arms[p.armIndex]!.is_production_equivalent) {
    const attempt = await finishEvalAttempt(input)
    p.attempts.push(attempt)
    return attempt
  }
  const attempt = gradeSynchronousAttempt(input)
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
