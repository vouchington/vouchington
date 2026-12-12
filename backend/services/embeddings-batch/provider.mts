import { requireVertexEnvironment, VERTEX_API_BASE_URL } from '@services/embeddings/vertex'
import { GEMINI_EMBEDDING_2_MODEL_ID } from '@services/embeddings/config'
import { googleRequest } from './google-http.mts'

export type VertexBatch = {
  name: string
  state: string
  outputInfo?: { gcsOutputDirectory?: string }
}

function jobUrl(name: string): string {
  const project = requireVertexEnvironment('VERTEX_PROJECT_ID')
  const projectNumber = requireVertexEnvironment('VERTEX_PROJECT_NUMBER')
  const match = /^projects\/([^/]+)\/locations\/us\/batchPredictionJobs\/([a-zA-Z0-9_-]+)$/.exec(
    name,
  )
  if (!match || (match[1] !== project && match[1] !== projectNumber)) {
    throw new Error('Vertex batch name does not belong to the configured project and location')
  }
  return `${VERTEX_API_BASE_URL}/${name}`
}

/* no-mistakes: integration=vertex */
export async function createVertexBatch(
  batchId: string,
  inputUri: string,
  outputUri: string,
): Promise<VertexBatch> {
  const project = requireVertexEnvironment('VERTEX_PROJECT_ID')
  const response = await googleRequest(
    `${VERTEX_API_BASE_URL}/projects/${encodeURIComponent(project)}/locations/us/batchPredictionJobs`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        displayName: `voucha-${batchId}`,
        model: `publishers/google/models/${GEMINI_EMBEDDING_2_MODEL_ID}`,
        inputConfig: { instancesFormat: 'jsonl', gcsSource: { uris: [inputUri] } },
        outputConfig: {
          predictionsFormat: 'jsonl',
          gcsDestination: { outputUriPrefix: outputUri },
        },
      }),
    },
  )
  const batch = (await response.json()) as VertexBatch
  jobUrl(batch.name)
  return batch
}

/* no-mistakes: integration=vertex */
export async function retrieveVertexBatch(name: string): Promise<VertexBatch> {
  const response = await googleRequest(jobUrl(name))
  return response.json() as Promise<VertexBatch>
}

/* no-mistakes: integration=vertex */
export async function stopVertexBatch(name: string): Promise<void> {
  const response = await googleRequest(`${jobUrl(name)}:cancel`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  await response.body?.cancel()
}

/* no-mistakes: integration=vertex */
export async function findVertexBatch(batchId: string): Promise<VertexBatch | null> {
  const project = requireVertexEnvironment('VERTEX_PROJECT_ID')
  const query = new URLSearchParams({ filter: `display_name="voucha-${batchId}"`, pageSize: '2' })
  let match: VertexBatch | null = null
  // A second match can appear even after a sparse page. Only trust a complete search.
  for (let page = 0; page < 5; page++) {
    // oxlint-disable-next-line no-await-in-loop -- each request needs the preceding page token
    const response = await googleRequest(
      `${VERTEX_API_BASE_URL}/projects/${encodeURIComponent(project)}/locations/us/batchPredictionJobs?${query.toString()}`,
    )
    // oxlint-disable-next-line no-await-in-loop -- decode the token before requesting another page
    const data = (await response.json()) as {
      batchPredictionJobs?: VertexBatch[]
      nextPageToken?: string
    }
    for (const batch of data.batchPredictionJobs ?? []) {
      if (match) throw new Error('Multiple Vertex jobs match one batch submission')
      jobUrl(batch.name)
      match = batch
    }
    if (!data.nextPageToken) return match
    query.set('pageToken', data.nextPageToken)
  }
  throw new Error('Vertex batch lookup exceeded its page limit')
}
