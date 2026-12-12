import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  isModelProviderError,
  type GenerateJsonRequest,
  type ModelCallResult,
  type ModelProviderError,
} from '@vouchington/ai/providers'
import {
  assertGeminiEnabled,
  assertSupportedRequest,
  geminiJsonRequest,
  parseGeminiJson,
} from '@modules/model-providers'
import { MAX_BATCH_INPUT_BYTES } from '@services/embeddings/batch/input-size-limits'
import { lifecycleColumnForVertexState } from './derive-status.mts'
import { gcsUri, uploadGcsFile } from './gcs.mts'
import { snapshotVertexOutput } from './orchestrator/result-source.mts'
import { streamBatchResults } from './orchestrator/results.mts'
import { createVertexBatch, retrieveVertexBatch } from './provider.mts'
import { isVertexBatchFailure } from './result-parser.mts'

// https://docs.cloud.google.com/gemini/platform/models/consumption-options/batch-inference
const MAX_TEXT_REQUESTS = 200_000
// Leave room for Vertex's echo of the request alongside the generated answer.
const MAX_REQUEST_BYTES = 8 * 1024 * 1024
const MAX_OUTPUT_LINE_BYTES = MAX_REQUEST_BYTES * 2

export type GeminiTextBatch<T> = {
  id: string
  model: string
  requests: ReadonlyMap<string, GenerateJsonRequest<T>>
}

function storagePrefix(id: string): string {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error('Invalid Gemini batch id')
  return `gemini-text/${id}/`
}

function* requestLines<T>({ requests, model }: GeminiTextBatch<T>) {
  let bytes = 0
  for (const [key, request] of requests) {
    if (!key || Buffer.byteLength(key) > 256) throw new Error('Invalid Gemini batch key')
    assertSupportedRequest({ provider: 'gemini', model }, request)
    const line = `${JSON.stringify({ key, request: geminiJsonRequest(request) })}\n`
    const length = Buffer.byteLength(line)
    bytes += length
    if (length > MAX_REQUEST_BYTES || bytes > MAX_BATCH_INPUT_BYTES)
      throw new Error('Gemini batch input exceeded its byte limit')
    yield line
  }
}

/**
 * Persist the caller's unique submission id first. A lost receipt can be reconciled with
 * findVertexBatch("text-" + id). Never resubmit a paid job on a transport failure.
 */
export async function submitGeminiTextBatch<T>(batch: GeminiTextBatch<T>, endpoint?: string) {
  await assertGeminiEnabled()
  if (batch.requests.size < 1 || batch.requests.size > MAX_TEXT_REQUESTS)
    throw new Error('Invalid Gemini batch request count')
  const prefix = storagePrefix(batch.id)
  const key = `${prefix}input.jsonl`
  const directory = await mkdtemp(join(tmpdir(), 'gemini-text-'))
  try {
    const path = join(directory, 'input.jsonl')
    await writeFile(path, requestLines(batch), { mode: 0o600 })
    await uploadGcsFile(path, key, endpoint)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
  const job = await createVertexBatch(
    `text-${batch.id}`,
    gcsUri(key),
    gcsUri(`${prefix}output/`),
    batch.model,
  )
  return job.name
}

type GeminiTextResult<T> =
  | { key: string; result: ModelCallResult<T> }
  | { key: string; error: ModelProviderError | 'provider-failure' }

/** Drain accepted jobs even after rollback. Partial success still requires per-row accounting. */
export async function pollGeminiTextBatch<T>(
  batch: GeminiTextBatch<T>,
  name: string,
  endpoint?: string,
) {
  const job = await retrieveVertexBatch(name)
  const status = lifecycleColumnForVertexState(job.state)
  if (!status || job.name !== name) throw new Error('Invalid Vertex batch poll response')
  if (status !== 'completed_at') return { status, state: job.state }
  const source = await snapshotVertexOutput(
    gcsUri(`${storagePrefix(batch.id)}output/`),
    job.outputInfo?.gcsOutputDirectory,
    batch.requests.size,
    endpoint,
    MAX_OUTPUT_LINE_BYTES,
  )
  // Validate membership before yielding any billable results. Re-read the exact pinned generations.
  const seen = new Set<string>()
  for await (const row of streamBatchResults(source)) {
    const key = row?.key ?? row?.instance?.key
    if (!key || !batch.requests.has(key) || seen.has(key))
      throw new Error('Unexpected or duplicate Gemini result key')
    seen.add(key)
  }
  if (seen.size !== batch.requests.size) throw new Error('Missing Gemini batch results')

  async function* results(): AsyncGenerator<GeminiTextResult<T>> {
    for await (const row of streamBatchResults(source)) {
      const key = row.key ?? row.instance!.key!
      if (isVertexBatchFailure(row)) {
        yield { key, error: 'provider-failure' }
        continue
      }
      // Vertex batch responses can omit responseId. The submission and row identify one paid call.
      const response = { responseId: `${batch.id}:${key}`, ...row.response }
      try {
        yield {
          key,
          result: parseGeminiJson(batch.model, batch.requests.get(key)!, response, 'batch'),
        }
      } catch (err) {
        if (!isModelProviderError(err)) throw err
        yield { key, error: err }
      }
    }
  }
  return { status, state: job.state, results: results() }
}
