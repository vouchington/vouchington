import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { createTestS3Bucket, putS3Object } from '@voucha/test-helpers/aws-emulator-s3'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import {
  readTestMediaTranscript,
  resetTestMediaTranscript,
  setTestMediaContentLength,
} from '@voucha/test-helpers/entities/media-uploads'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'
import * as google from '@modules/model-providers/google-client'
import * as vertex from '@modules/vertex'
import { createMediaUpload, completeMediaUpload } from '../media-uploads.mts'
import { processMediaUpload } from '../process-media-upload.mts'
import * as gcs from '../media-transcript-gcs.mts'
import * as storage from '../media-storage.mts'

const MODEL = 'gemini-3.5-flash'
const EMPTY = { candidates: [{ content: { parts: [{ text: '{"segments":[]}' }] } }] }

describe('large transcript staging', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('stages a large original before transcription and removes the staged copy', async () => {
    const owner = await createTestUserDirect()
    const Bucket = await createTestS3Bucket('transcript-stage-large')
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
    vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
    const Body = await readFile(new URL('../fixtures/silent.wav', import.meta.url))
    const { id } = await createMediaUpload(owner.id, {
      content_type: 'audio/wav',
      content_length: Body.length,
    })
    await putS3Object({ Bucket, Key: `uploads/${id}`, Body, Tagging: 'pending=true' })
    await completeMediaUpload(owner.id, id)
    await processMediaUpload(id)
    await resetTestMediaTranscript(id)
    const length = 20 * 1024 * 1024 + 1
    await setTestMediaContentLength(id, length)
    vi.spyOn(storage, 'readMediaObject').mockResolvedValue({
      Body: (async function* () {
        yield Buffer.alloc(length)
      })(),
    })
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('MEDIA_TRANSCRIPT_MODEL', MODEL)
    vi.stubEnv('VERTEX_BATCH_BUCKET', 'transcript-stage')
    vi.spyOn(vertex, 'getVertexAccessToken').mockResolvedValue('token')
    const gemini = vi.spyOn(google, 'vertexGeminiClient').mockResolvedValue(EMPTY)
    const upload = vi.spyOn(gcs, 'uploadGcsMedia').mockResolvedValue(undefined)
    const remove = vi.spyOn(gcs, 'deleteGcsObject').mockResolvedValue(undefined)
    await processMediaUpload(id)
    expect(upload).toHaveBeenCalledWith(
      expect.anything(),
      `media-transcripts/${id}`,
      'audio/wav',
      length,
    )
    expect(remove).toHaveBeenCalledTimes(2)
    expect(remove.mock.invocationCallOrder[1]).toBeGreaterThan(gemini.mock.invocationCallOrder[0]!)
    expect(gemini).toHaveBeenCalledTimes(1)
    expect((await readTestMediaTranscript(id))?.transcript_segments).toEqual([])
  })
})
