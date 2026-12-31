import { errorStatus } from '@agents/_shared/alarm-provider-failure'
import { alarmReceiptFailure } from './report-failure.mts'
import type { ModelSelection } from '@modules/model-providers/types'
import { collectBatchUsage, checkpointPaidAttempt, type UsageWriter } from './usage.mts'
import { GoogleBatchApiError } from '@services/embeddings-batch/google-http'
import type { pollJsonBatch } from '@modules/model-providers/batch'
import { evalProvider } from './provider.mts'
import {
  checkpointEvalJob,
  deferEvalPoll,
  hasPendingReceipts,
  type EvalJob,
} from '@services/evals/job-store'
import { finishEvalAttempt, prepareEvalRequest } from './execution.mts'

// Keep transient and unclassified failures retryable. Only handle errors from
// receipt retrieval here, never failures writing usage or publishing history.
export function unavailableReceipt(
  job: EvalJob,
  selection: ModelSelection,
  error: unknown,
): undefined {
  // A missing GCS generation is not evidence that the Vertex receipt expired.
  const storage = error instanceof GoogleBatchApiError && error.storage
  // A permanent client or credential error says nothing about receipt lifetime.
  const status = errorStatus(error)
  if (!storage && (status === 404 || status === 410)) return undefined
  return alarmReceiptFailure(job, selection, error)
}

// After refusal no more content may leave the service. Poll one existing receipt
// per claim using only its original request ids and discard all returned content.
export async function reconcileRefusal(
  job: EvalJob,
  alreadyRefused: boolean,
  poll?: typeof pollJsonBatch<unknown>,
  writer?: UsageWriter,
) {
  const p = job.progress
  const pending = p.pending ?? {}
  const arm = p.arms.find(a => pending[a.prompt_version_id]?.length)
  // No provider access is needed at the retention deadline. Publish all remaining
  // arms together so a lost claim cannot leave an expired job partially settled.
  if (job.receipts_expired) {
    for (const [promptId, entries] of Object.entries(pending)) {
      for (const { caseId, ordinal } of entries) {
        p.attempts.push({
          prompt_version_id: promptId,
          eval_case_id: caseId,
          attempt_number: ordinal,
          cost_microunits: 0,
          passed: null,
          error_kind: 'provider',
          raw_output: null,
          candidate_scores: {},
          grader_detail: { reason: 'receipt_unavailable' },
        })
      }
    }
    p.pending = {}
    return true
  }
  if (!arm || p.keyId !== null) return true
  if (arm.provider === 'typesafe') throw new TypeError('Invalid eval provider')
  const selection = { provider: arm.provider, model: arm.model }
  const batch = arm.provider_batch_ids.at(-1)!
  const entries = pending[arm.prompt_version_id]!
  const snapshot = {
    id: '',
    candidate_snapshot: [],
    expected_labels: [],
    input_snapshot: { title: '', body: '' },
  }
  const request = await prepareEvalRequest('Reconcile usage', {
    ...snapshot,
    grader_kind: 'topics',
    candidate_snapshot: [{ key: 'a', title: 'Receipt', body: '' }],
  })
  const items = entries.map(({ id }) => ({ id, request }))
  const results = await (
    poll ? poll(selection, batch, items) : evalProvider(job, arm, selection).poll(batch, items)
  ).catch((err: unknown) => unavailableReceipt(job, selection, err))
  if (results !== null) {
    const record = collectBatchUsage(job)
    for (const { id, caseId, ordinal } of entries) {
      const row = results?.get(id)
      const billed = row && ('result' in row ? row.result : row.billed)
      /* oxlint-disable no-await-in-loop -- bound ledger writes to one connection */
      const attempt = await finishEvalAttempt(
        {
          snapshot: { ...snapshot, id: caseId },
          promptVersionId: arm.prompt_version_id,
          attemptNumber: ordinal,
          communityId: job.community_id,
          byo: false,
          result: { error: results ? 'cancelled' : 'provider', billed },
          bounds: arm.effective_bounds ?? undefined,
          detail: { reason: results ? p.refusal : 'receipt_unavailable' },
        },
        record,
      )
      /* oxlint-enable no-await-in-loop */
      p.attempts.push(attempt)
    }
    p.pending = { ...pending, [arm.prompt_version_id]: [] }
    if (!(await checkpointPaidAttempt(job, 'batch', writer))) return false
    if (!hasPendingReceipts(p)) return true
  }
  // Persist the refusal once so a later permission change cannot resume execution.
  if (results === null && alreadyRefused) await deferEvalPoll(job)
  else await checkpointEvalJob(job, results === null ? 60 : 0)
  return false
}
