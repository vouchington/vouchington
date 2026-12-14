import { recordAiUsage } from '@services/ai-usage/record'
import { checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { finishEvalAttempt, safeGradeEvalAttempt, type AttemptInput } from './execution.mts'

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

// Unlike a batch receipt, a synchronous response cannot be retrieved again.
// Persist the attempt and only the billing fields before any ledger I/O.
export async function saveRunnerAttempt(job: EvalJob, input: AttemptInput, record?: UsageWriter) {
  const p = job.progress
  if (p.keyId === null && !p.pilot && !p.arms[p.armIndex]!.is_production_equivalent) {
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
