import { createHash } from 'node:crypto'
import { EMBEDDING_DIMENSION } from '../backend/services/embeddings/config.mts'
import {
  createFakeGcsStore,
  drainRequestBody,
  readRequestBytes,
  setBounded,
} from './fake-vertex-gcs.mts'

const MAX_STORED_JOBS = 128

type StoredJob = {
  name: string
  displayName: string
  state: string
  outputInfo: { gcsOutputDirectory: string }
}

function fakeEmbedding(seed: string): number[] {
  const values: number[] = []
  for (let block = 0; values.length < EMBEDDING_DIMENSION; block += 1) {
    const digest = createHash('sha256').update(seed).update(String(block)).digest()
    for (const byte of digest) values.push(byte / 255 - 0.5)
  }
  const vector = values.slice(0, EMBEDDING_DIMENSION)
  const norm = Math.hypot(...vector)
  return vector.map(value => value / norm)
}

function stripGsPrefix(uri: string): string {
  const match = /^gs:\/\/[^/]+\/(.*)$/.exec(uri)
  return match?.[1] ?? uri
}

function ensureTrailingSlash(prefix: string): string {
  return prefix.endsWith('/') ? prefix : `${prefix}/`
}

export function createFakeGoogleHandler(project: string, textResponse?: (key?: string) => unknown) {
  const gcs = createFakeGcsStore()
  const jobs = new Map<string, StoredJob>()
  let nextJobId = 1

  return async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response | undefined> => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    const body = init?.body ?? (input instanceof Request ? input.body : undefined)

    if (url.origin === 'https://sts.googleapis.com' && url.pathname === '/v1/token') {
      await drainRequestBody(body)
      return Response.json({ access_token: 'local-fake-federated-token', token_type: 'Bearer' })
    }
    if (
      url.origin === 'https://iamcredentials.googleapis.com' &&
      url.pathname.endsWith(':generateAccessToken')
    ) {
      await drainRequestBody(body)
      return Response.json({
        accessToken: 'local-fake-vertex-token',
        expireTime: '2099-01-01T00:00:00Z',
      })
    }
    if (url.origin === 'https://storage.googleapis.com') {
      return gcs.handleRequest(url, method, body)
    }
    if (url.origin !== 'https://aiplatform.us.rep.googleapis.com') return undefined

    if (textResponse && method === 'POST' && url.pathname.endsWith(':generateContent')) {
      await drainRequestBody(body)
      return Response.json(textResponse())
    }
    if (method === 'POST' && url.pathname.endsWith(':embedContent')) {
      const text = (await readRequestBytes(body)).toString('utf8')
      return Response.json({
        embedding: { values: fakeEmbedding(text) },
        usageMetadata: { promptTokenCount: 1 },
      })
    }
    if (method === 'POST' && url.pathname.endsWith('/batchPredictionJobs')) {
      const payload = JSON.parse((await readRequestBytes(body)).toString('utf8')) as {
        displayName?: string
        inputConfig?: { gcsSource?: { uris?: string[] } }
        outputConfig?: { gcsDestination?: { outputUriPrefix?: string } }
      }
      const inputUri = payload.inputConfig?.gcsSource?.uris?.[0] ?? ''
      const outputUriPrefix = payload.outputConfig?.gcsDestination?.outputUriPrefix ?? ''
      const inputKey = stripGsPrefix(inputUri)
      const inputEntry = gcs.objects.get(inputKey)
      if (!inputEntry) return new Response('Input batch object not found', { status: 404 })
      const outputLines: string[] = []
      for (const rawLine of inputEntry.data.toString('utf8').split('\n')) {
        const line = rawLine.trim()
        if (!line) continue
        const record = JSON.parse(line) as { key?: string; request?: unknown }
        if (inputKey.startsWith('gemini-text/')) {
          outputLines.push(
            JSON.stringify({
              key: record.key,
              response: textResponse?.(record.key) ?? {
                candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '1' }] } }],
                usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
              },
            }),
          )
          continue
        }
        const values = fakeEmbedding(JSON.stringify(record.request ?? line))
        outputLines.push(
          JSON.stringify({ key: record.key, response: { embedding: { values }, tokenCount: '1' } }),
        )
      }
      gcs.objects.delete(inputKey)
      const outputPrefix = ensureTrailingSlash(stripGsPrefix(outputUriPrefix))
      gcs.putObject(
        `${outputPrefix}predictions.jsonl`,
        Buffer.from(outputLines.length > 0 ? `${outputLines.join('\n')}\n` : '', 'utf8'),
      )
      const name = `projects/${project}/locations/us/batchPredictionJobs/fake-${nextJobId++}`
      setBounded(
        jobs,
        name,
        {
          name,
          displayName: payload.displayName ?? '',
          state: 'JOB_STATE_SUCCEEDED',
          outputInfo: { gcsOutputDirectory: outputUriPrefix },
        },
        MAX_STORED_JOBS,
      )
      return Response.json({ name, state: 'JOB_STATE_PENDING' })
    }
    if (method === 'GET' && url.pathname.endsWith('/batchPredictionJobs')) {
      const filter = url.searchParams.get('filter') ?? ''
      const displayName = /display_name="([^"]+)"/.exec(filter)?.[1]
      const batchPredictionJobs: Array<Omit<StoredJob, 'displayName'>> = []
      for (const { name, displayName: jobDisplayName, state, outputInfo } of jobs.values()) {
        if (!displayName || jobDisplayName === displayName) {
          batchPredictionJobs.push({ name, state, outputInfo })
        }
      }
      return Response.json({ batchPredictionJobs })
    }
    if (
      method === 'POST' &&
      url.pathname.includes('/batchPredictionJobs/') &&
      url.pathname.endsWith(':cancel')
    ) {
      await drainRequestBody(body)
      const name = url.pathname.slice('/v1/'.length, -':cancel'.length)
      const job = jobs.get(name)
      if (job) job.state = 'JOB_STATE_CANCELLED'
      return Response.json({})
    }
    if (method === 'GET' && url.pathname.includes('/batchPredictionJobs/')) {
      const name = url.pathname.slice('/v1/'.length)
      const job = jobs.get(name)
      return job
        ? Response.json({ name: job.name, state: job.state, outputInfo: job.outputInfo })
        : Response.json({ name, state: 'JOB_STATE_FAILED' })
    }
    return undefined
  }
}
