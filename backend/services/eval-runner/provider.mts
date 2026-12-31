import { alarmReceiptFailure } from './report-failure.mts'
import { findVertexBatch } from '@services/embeddings-batch/provider'
import {
  createJsonProvider,
  type JsonBatchItem,
  type JsonBatchResult,
  type ModelSelection,
} from '@modules/model-providers'
import { pollGeminiTextBatch, submitGeminiTextBatch } from '@services/embeddings-batch/gemini-text'
import { checkpointEvalJob, type EvalJob, type Progress } from '@services/evals/job-store'

function submissionId(job: EvalJob, arm: Progress['arms'][number]) {
  // Refusal can drain a different arm from the current cursor. Use its position in the frozen roster.
  return `${job.id}_${job.progress.arms.indexOf(arm)}_${job.progress.round}`
}

// A crash or transport failure can lose the receipt after Vertex accepted the job.
// Keep the pending rows through empty lookups until the existing receipt deadline.
export async function recoverVertexReceipt(job: EvalJob) {
  const p = job.progress
  const arm = p.arms[p.armIndex]!
  if (
    job.receipts_expired ||
    p.phase !== 'submitting' ||
    arm.provider !== 'gemini' ||
    !p.pending?.[arm.prompt_version_id]?.length
  )
    return true
  const receipt = await findVertexBatch(`text-${submissionId(job, arm)}`).catch((err: unknown) =>
    alarmReceiptFailure(job, { provider: 'gemini', model: arm.model }, err),
  )
  if (!receipt) return false
  arm.provider_batch_ids.push(receipt.name)
  p.phase = 'polling'
  return checkpointEvalJob(job, 600)
}

export function evalProvider(
  job: EvalJob,
  arm: Progress['arms'][number],
  selection: ModelSelection,
) {
  const id = submissionId(job, arm)
  function batch<T>(model: string, items: readonly JsonBatchItem<T>[]) {
    return { id, model, requests: new Map(items.map(item => [item.id, item.request])) }
  }
  return createJsonProvider(selection, undefined, {
    submit: (model, items) => submitGeminiTextBatch(batch(model, items)),
    async poll<T>(model: string, name: string, items: readonly JsonBatchItem<T>[]) {
      const poll = await pollGeminiTextBatch(batch(model, items), name)
      if (!poll.results) return null
      const results = new Map<string, JsonBatchResult<T>>()
      for await (const row of poll.results) {
        if ('result' in row) results.set(row.key, { result: row.result })
        else if (row.error === 'provider-failure') results.set(row.key, { error: 'provider' })
        else results.set(row.key, { error: 'invalid_output', billed: row.error.billedResponse })
      }
      const error =
        poll.status === 'cancelled_at'
          ? 'cancelled'
          : poll.state === 'JOB_STATE_EXPIRED'
            ? 'timeout'
            : 'provider'
      for (const key of poll.missingKeys) results.set(key, { error })
      return results
    },
  })
}
