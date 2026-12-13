import { computeOutputText } from '@vouchington/ai/openai'
import {
  ModelProviderError,
  type BilledModelResponse,
  type GenerateJsonRequest,
  type ModelCallResult,
  buildAnthropicJsonParams,
  buildOpenAIJsonParams,
  isModelProviderError,
  parseAnthropicJsonMessage,
  parseOpenAIJsonResponse,
} from '@vouchington/ai/providers'
import { getOpenAIClient, toStreamingFile } from '@modules/openai-utils/client'
import { describeBatchError, type BatchDiagnostic } from './batch-diagnostic.mts'
import { getAnthropicClient } from './anthropic-client.mts'
import { assertSupportedRequest } from './generate.mts'
import { openAIBatchRows } from './openai-batch-rows.mts'
import type { ModelSelection } from './types.mts'

export type JsonBatchItem<T> = { id: string; request: GenerateJsonRequest<T> }
export type JsonBatchResult<T> =
  | { result: ModelCallResult<T> }
  | {
      error: 'provider' | 'invalid_output' | 'timeout' | 'cancelled'
      billed?: BilledModelResponse
      diagnostic?: BatchDiagnostic
    }

const endpoint = '/v1/responses'
const options = { maxRetries: 0, timeout: 60_000 }
// Allow the full processing window plus a day for reconciliation.
const expiry = { anchor: 'created_at', seconds: 2 * 86_400 } as const

function assertBatchProvider({ provider }: ModelSelection) {
  if (provider !== 'openai' && provider !== 'anthropic')
    throw new ModelProviderError('unsupported-parameter', 'Unsupported batch provider.', {
      retryClass: 'permanent',
    })
}

/* no-mistakes: integration=anthropic */
/* no-mistakes: integration=openai */
export async function submitJsonBatch<T>(
  selection: ModelSelection,
  items: readonly JsonBatchItem<T>[],
  apiKey?: string,
): Promise<string> {
  assertBatchProvider(selection)
  if (!items.length || items.length > 50_000) throw new RangeError('Invalid batch size')
  const ids = new Set<string>()
  for (const { id, request } of items) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || ids.has(id)) throw new Error('Invalid batch item id')
    ids.add(id)
    assertSupportedRequest(selection, request)
  }

  const { model } = selection
  if (selection.provider === 'anthropic') {
    const requests = items.map(({ id, request }) => ({
      custom_id: id,
      params: buildAnthropicJsonParams(model, request),
    }))
    return (await getAnthropicClient(apiKey).messages.batches.create({ requests }, options)).id
  }

  // Let the SDK encode multipart. Node's FormData cannot cross the Undici transport boundary.
  async function* jsonl() {
    for (const { id, request } of items) {
      yield `${JSON.stringify({
        custom_id: id,
        method: 'POST',
        url: endpoint,
        body: { ...buildOpenAIJsonParams({ ...request, flex: false }), model, store: false },
      })}\n`
    }
  }
  const client = getOpenAIClient(apiKey)
  const file = toStreamingFile(jsonl(), 'requests.jsonl', { type: 'application/jsonl' })
  const input = await client.files.create(
    { purpose: 'batch', file, expires_after: expiry },
    options,
  )
  const batch = await client.batches.create(
    {
      input_file_id: input.id,
      endpoint,
      completion_window: '24h',
      output_expires_after: expiry,
    },
    options,
  )
  return batch.id
}

// The provider may return its ordinary synchronous tier in a batch response.
function parseResult<T>(parse: () => ModelCallResult<T>): JsonBatchResult<T> {
  try {
    return { result: { ...parse(), serviceTier: 'batch' } }
  } catch (err) {
    if (isModelProviderError(err) && err.billedResponse) {
      return { error: 'invalid_output', billed: { ...err.billedResponse, serviceTier: 'batch' } }
    }
    throw err
  }
}

/** Poll once. Terminal results include all requested ids, even those absent from the output. */
/* no-mistakes: integration=anthropic */
/* no-mistakes: integration=openai */
export async function pollJsonBatch<T>(
  selection: ModelSelection,
  batchId: string,
  items: readonly JsonBatchItem<T>[],
  apiKey?: string,
): Promise<Map<string, JsonBatchResult<T>> | null> {
  assertBatchProvider(selection)
  const requests = new Map(items.map(item => [item.id, item.request]))
  const results = new Map<string, JsonBatchResult<T>>()
  let missing: 'provider' | 'timeout' | 'cancelled' = 'provider'
  const causes: BatchDiagnostic['errors'] = []

  if (selection.provider === 'anthropic') {
    const batches = getAnthropicClient(apiKey).messages.batches
    const batch = await batches.retrieve(batchId, {}, options)
    if (batch.processing_status !== 'ended') return null
    let count = 0
    for await (const { custom_id: id, result } of await batches.results(batchId, {}, options)) {
      if (++count > items.length) throw new Error('Unexpected batch result count')
      const request = requests.get(id)
      if (!request || results.has(id)) continue
      if (result.type === 'succeeded') {
        results.set(
          id,
          parseResult(() => parseAnthropicJsonMessage(result.message, request)),
        )
      } else if (result.type === 'errored') {
        const errors = [describeBatchError(result.error.error)]
        results.set(id, { error: 'provider', diagnostic: { batchId, customId: id, errors } })
      } else {
        results.set(id, { error: result.type === 'expired' ? 'timeout' : 'cancelled' })
      }
    }
  } else {
    const client = getOpenAIClient(apiKey)
    const batch = await client.batches.retrieve(batchId, options)
    if (!['completed', 'failed', 'expired', 'cancelled'].includes(batch.status)) return null
    if (batch.status === 'expired') missing = 'timeout'
    if (batch.status === 'cancelled') missing = 'cancelled'
    // Batch-level details repeat on missing items. Bound the sample to avoid quadratic history.
    for (const reason of batch.errors?.data?.slice(0, 8) ?? [])
      causes.push(describeBatchError(reason))
    let malformed = false
    for (const fileId of [batch.output_file_id, batch.error_file_id]) {
      if (!fileId) continue
      // oxlint-disable-next-line no-await-in-loop -- only one result file is buffered at a time
      const file = await client.files.content(fileId, options)
      // oxlint-disable-next-line no-await-in-loop -- stream each of the two terminal files independently
      for await (const row of openAIBatchRows(file, items.length)) {
        if (!row) {
          malformed = true
          continue
        }
        const id = row.custom_id
        const request = requests.get(id)
        if (!request || results.has(id)) continue
        const body = row.response?.body
        if (row.response?.status_code === 200 && body?.id && Array.isArray(body.output)) {
          const response = { ...body, output_text: computeOutputText(body.output) }
          results.set(
            id,
            parseResult(() =>
              parseOpenAIJsonResponse(response, request, selection.model, 'direct'),
            ),
          )
        } else {
          const cause = describeBatchError(row.error ?? body?.error, row.response?.status_code)
          const code = cause.code
          results.set(id, {
            diagnostic: { batchId, customId: id, errors: [cause] },
            error:
              code === 'batch_expired'
                ? 'timeout'
                : code === 'batch_cancelled'
                  ? 'cancelled'
                  : 'provider',
          })
        }
      }
    }
    if (malformed) causes.push({ type: 'malformed_result' })
  }
  for (const id of requests.keys()) {
    if (results.has(id)) continue
    results.set(id, {
      error: missing,
      ...(causes.length ? { diagnostic: { batchId, customId: id, errors: causes } } : {}),
    })
  }
  return results
}
