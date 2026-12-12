import onError from '@modules/on-error'
import type { pollJsonBatch } from '@modules/model-providers/batch'
import { createJsonProvider } from '@modules/model-providers'
import { checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { isModelProviderError } from '@vouchington/ai/providers'
import { finishEvalAttempt, prepareEvalRequest } from './execution.mts'

// SDK exceptions can include request bodies. Report only machine-readable metadata.
export function reportFailure(job: EvalJob, stage: string, error: unknown) {
  const arm = job.progress.arms[job.progress.armIndex]!
  const status =
    error instanceof Error && 'status' in error && typeof error.status === 'number'
      ? error.status
      : undefined
  const code = isModelProviderError(error)
    ? error.code
    : error instanceof TypeError
      ? 'type_error'
      : error instanceof Error && error.name === 'TimeoutError'
        ? 'timeout'
        : 'unknown'
  const detail = { stage, status, code, jobId: job.id, provider: arm.provider, model: arm.model }
  const report: Error & { extra?: typeof detail } = new Error(
    `Eval ${stage} failed (${status ?? code})`,
  )
  report.extra = detail
  onError(report)
  return detail
}

// After refusal no more content may leave the service. Poll one existing receipt
// per claim using only its original request ids and discard all returned content.
export async function reconcileRefusal(job: EvalJob, poll?: typeof pollJsonBatch<unknown>) {
  const p = job.progress
  const pending = p.pending ?? {}
  const arm = p.arms.find(a => pending[a.prompt_version_id]?.length)
  if (!arm || job.timed_out || p.keyId !== null) return true
  if (arm.provider !== 'openai' && arm.provider !== 'anthropic')
    throw new TypeError('Invalid eval provider')
  const selection = { provider: arm.provider, model: arm.model }
  const batch = arm.provider_batch_ids.at(-1)!
  const entries = pending[arm.prompt_version_id]!
  const snapshot = {
    id: '',
    candidate_snapshot: [],
    expected_labels: [],
    input_snapshot: { title: '', body: '' },
  }
  const request = await prepareEvalRequest('Reconcile usage', snapshot)
  const items = entries.map(({ id }) => ({ id, request }))
  const results = await (poll
    ? poll(selection, batch, items)
    : createJsonProvider(selection).poll(batch, items))
  if (results) {
    for (const { id, caseId, ordinal } of entries) {
      const row = results.get(id)
      const billed = row && ('result' in row ? row.result : row.billed)
      /* oxlint-disable no-await-in-loop -- bound ledger writes to one connection */
      // no-mistakes-disable-next-line query-reached-per-item: serialize the idempotent ledger claim for each paid response
      const attempt = await finishEvalAttempt({
        snapshot: { ...snapshot, id: caseId },
        promptVersionId: arm.prompt_version_id,
        attemptNumber: ordinal,
        communityId: job.community_id,
        byo: false,
        result: { error: 'cancelled', billed },
        threshold: 0,
        detail: { reason: p.refusal },
      })
      /* oxlint-enable no-await-in-loop */
      p.attempts.push(attempt)
    }
    pending[arm.prompt_version_id] = []
    if (!Object.values(pending).some(group => group.length)) return true
  }
  await checkpointEvalJob(job, results ? 0 : 60)
  return false
}
