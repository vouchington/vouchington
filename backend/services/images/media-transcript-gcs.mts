import { Readable } from 'node:stream'
import { getVertexAccessToken, requireVertexEnvironment } from '@modules/vertex'
import { apiEgressProxyTransport } from '@modules/api-egress-proxy'

export function gcsUri(key: string) {
  return `gs://${requireVertexEnvironment('VERTEX_BATCH_BUCKET')}/${key}`
}

/* no-mistakes: integration=gcs */
export async function uploadGcsMedia(
  body: AsyncIterable<Uint8Array>,
  key: string,
  mimeType: string,
  length: number,
) {
  const bucket = requireVertexEnvironment('VERTEX_BATCH_BUCKET')
  const query = new URLSearchParams({ uploadType: 'media', name: key, ifGenerationMatch: '0' })
  const token = await getVertexAccessToken()
  let size = 0
  const counted = Readable.from(
    (async function* () {
      for await (const chunk of body) {
        size += chunk.byteLength
        if (size > length) throw new Error('Media length changed')
        yield chunk
      }
      if (size !== length) throw new Error('Media length changed')
    })(),
  )
  const response = await apiEgressProxyTransport.getRoutedFetch('gemini_embeddings_enabled')(
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?${query.toString()}`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': mimeType },
      body: Readable.toWeb(counted) as unknown as RequestInit['body'],
      duplex: 'half',
      signal: AbortSignal.timeout(120_000),
    } as RequestInit,
  )
  await response.body?.cancel()
  if (!response.ok) throw new Error('Could not stage media for transcription')
}

const VERTEX_CLEANUP_ENVIRONMENT = [
  'VERTEX_BATCH_BUCKET',
  'VERTEX_LOCATION',
  'VERTEX_PROJECT_NUMBER',
  'VERTEX_WIF_POOL_ID',
  'VERTEX_WIF_PROVIDER_ID',
  'VERTEX_SERVICE_ACCOUNT_EMAIL',
] as const

export async function removeStagedMediaTranscript(id: string) {
  if (VERTEX_CLEANUP_ENVIRONMENT.some(name => !process.env[name]?.trim())) return
  await deleteGcsObject(`media-transcripts/${id}`)
}

/* no-mistakes: integration=gcs */
export async function deleteGcsObject(key: string) {
  const bucket = requireVertexEnvironment('VERTEX_BATCH_BUCKET')
  // ast-grep-ignore: no-three-sequential-awaits -- the access token authorizes the delete request, and the response body is cancelled after that request returns
  const token = await getVertexAccessToken()
  const response = await apiEgressProxyTransport.getRoutedFetch('gemini_embeddings_enabled')(
    `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(key)}`,
    {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15000),
    },
  )
  await response.body?.cancel()
  if (!response.ok && response.status !== 404) throw new Error('Could not remove staged media')
}
