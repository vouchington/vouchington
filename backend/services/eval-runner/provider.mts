import {
  createJsonProvider,
  type JsonBatchItem,
  type JsonBatchResult,
  type ModelSelection,
} from '@modules/model-providers'
import { pollGeminiTextBatch, submitGeminiTextBatch } from '@services/embeddings-batch/gemini-text'
import type { EvalJob, Progress } from '@services/evals/job-store'

export function evalProvider(
  job: EvalJob,
  arm: Progress['arms'][number],
  selection: ModelSelection,
) {
  // Refusal can drain a different arm from the current cursor. Use its position in the frozen roster.
  const id = `${job.id}_${job.progress.arms.indexOf(arm)}_${job.progress.round}`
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
