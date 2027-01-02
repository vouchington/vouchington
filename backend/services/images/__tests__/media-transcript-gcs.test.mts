import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { apiEgressProxyTransport } from '@modules/api-egress-proxy'
import * as vertex from '@modules/vertex'
import {
  deleteGcsObject,
  gcsUri,
  removeStagedMediaTranscript,
  uploadGcsMedia,
} from '../media-transcript-gcs.mts'

const KEY = 'media-transcripts/upload-1'

async function* body(bytes: Uint8Array) {
  yield bytes
}

describe('staged transcript media', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('names the staged object in the batch bucket', () => {
    vi.stubEnv('VERTEX_BATCH_BUCKET', 'synthetic-embeddings')
    expect(gcsUri(KEY)).toBe('gs://synthetic-embeddings/media-transcripts/upload-1')
  })

  it('uploads a staged object and removes it', async () => {
    const fixture = createVertexHttpFixture()
    const bytes = Buffer.from('staged-audio')
    fixture.agent
      .get('https://storage.googleapis.com')
      .intercept({
        method: 'POST',
        path: '/upload/storage/v1/b/synthetic-embeddings/o?uploadType=media&name=media-transcripts%2Fupload-1&ifGenerationMatch=0',
      })
      .reply(200, {})
    fixture.agent
      .get('https://storage.googleapis.com')
      .intercept({
        method: 'DELETE',
        path: '/storage/v1/b/synthetic-embeddings/o/media-transcripts%2Fupload-1',
      })
      .reply(204)
    await fixture.run(async () => {
      await expect(
        uploadGcsMedia(body(bytes), KEY, 'audio/wav', bytes.length),
      ).resolves.toBeUndefined()
      await expect(deleteGcsObject(KEY)).resolves.toBeUndefined()
    })
  })

  it('rejects a staged object whose length changed', async () => {
    vi.stubEnv('VERTEX_BATCH_BUCKET', 'synthetic-embeddings')
    vi.spyOn(vertex, 'getVertexAccessToken').mockResolvedValue('synthetic-vertex-token')
    vi.spyOn(apiEgressProxyTransport, 'getRoutedFetch').mockReturnValue(async (_input, init) => {
      const stream = init?.body as AsyncIterable<Uint8Array>
      for await (const chunk of stream) void chunk
      return new Response(null, { status: 200 })
    })
    await expect(uploadGcsMedia(body(Buffer.from('ab')), KEY, 'audio/wav', 1)).rejects.toThrow(
      'Media length changed',
    )
  })

  it('rejects a failed stage upload', async () => {
    const fixture = createVertexHttpFixture()
    const bytes = Buffer.from('staged-audio')
    fixture.agent
      .get('https://storage.googleapis.com')
      .intercept({
        method: 'POST',
        path: '/upload/storage/v1/b/synthetic-embeddings/o?uploadType=media&name=media-transcripts%2Fupload-1&ifGenerationMatch=0',
      })
      .reply(500, {})
    await fixture.run(async () => {
      await expect(uploadGcsMedia(body(bytes), KEY, 'audio/wav', bytes.length)).rejects.toThrow(
        'Could not stage media for transcription',
      )
    })
  })

  it('treats a missing staged object as already removed', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://storage.googleapis.com')
      .intercept({
        method: 'DELETE',
        path: '/storage/v1/b/synthetic-embeddings/o/media-transcripts%2Fupload-1',
      })
      .reply(404)
    await fixture.run(async () => {
      await expect(deleteGcsObject(KEY)).resolves.toBeUndefined()
    })
  })

  it('rejects a failed staged-object delete', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://storage.googleapis.com')
      .intercept({
        method: 'DELETE',
        path: '/storage/v1/b/synthetic-embeddings/o/media-transcripts%2Fupload-1',
      })
      .reply(500)
    await fixture.run(async () => {
      await expect(deleteGcsObject(KEY)).rejects.toThrow('Could not remove staged media')
    })
  })

  it('removes a staged copy when Vertex cleanup is configured', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://storage.googleapis.com')
      .intercept({
        method: 'DELETE',
        path: '/storage/v1/b/synthetic-embeddings/o/media-transcripts%2Fupload-1',
      })
      .reply(204)
    await fixture.run(async () => {
      await expect(removeStagedMediaTranscript('upload-1')).resolves.toBeUndefined()
    })
  })
})
