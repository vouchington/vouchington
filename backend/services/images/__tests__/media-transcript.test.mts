import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { processUserDeletionPhaseBatch } from '../../users/delete-phases.mts'
import { createTestS3Bucket, putS3Object } from '@voucha/test-helpers/aws-emulator-s3'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { featureFlagsConfig } from '@services/feature-flags/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  holdTestMediaTranscriptClaim,
  readTestMediaTranscript,
  resetTestMediaTranscript,
  setTestUploadWithheld,
} from '@voucha/test-helpers/entities/media-uploads'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'
import { imagesWorkConfig } from '../work-limits.mts'
import {
  createMediaUpload,
  completeMediaUpload,
  deleteMediaUpload,
  getMediaUpload,
} from '../media-uploads.mts'
import { processMediaUpload, recoverMediaUploads } from '../process-media-upload.mts'
import { parseTranscript } from '../media-transcript-parse.mts'
import { streamMediaUploads } from '../../account-data-requests/stream.mts'
import * as convert from '../media-convert.mts'
async function convertedAudio() {
  const owner = await createTestUserDirect()
  const Bucket = await createTestS3Bucket('transcript')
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
  return { id, owner }
}

describe('private media transcripts', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('stores an empty transcript after conversion and stays unpublished', async () => {
    const { id, owner } = await convertedAudio()
    expect(await readTestMediaTranscript(id)).toMatchObject({
      transcript_segments: [],
      duration_seconds: expect.any(Number),
    })
    expect((await readTestMediaTranscript(id))?.transcript_completed_at).toBeInstanceOf(Date)
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('does not transcribe a completed upload twice', async () => {
    const { id } = await convertedAudio()
    const first = await readTestMediaTranscript(id)
    await processMediaUpload(id)
    await processMediaUpload(id)
    expect(await readTestMediaTranscript(id)).toEqual(first)
  })

  it('fails closed when the overall spend cap is reached', async () => {
    const first = await convertedAudio()
    const used = (await readTestMediaTranscript(first.id))?.duration_seconds ?? 0
    expect(used).toBeGreaterThan(0)
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_overall_seconds: used,
    })
    try {
      const second = await convertedAudio()
      expect((await readTestMediaTranscript(first.id))?.transcript_completed_at).toBeInstanceOf(
        Date,
      )
      expect((await readTestMediaTranscript(second.id))?.transcript_completed_at).toBeNull()
    } finally {
      restore()
    }
  })

  it('fails closed when the person spend cap is reached', async () => {
    const owner = await createTestUserDirect()
    const Bucket = await createTestS3Bucket('transcript-cap')
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
    vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
    const Body = await readFile(new URL('../fixtures/silent.wav', import.meta.url))
    const first = await createMediaUpload(owner.id, {
      content_type: 'audio/wav',
      content_length: Body.length,
    })
    await putS3Object({ Bucket, Key: `uploads/${first.id}`, Body, Tagging: 'pending=true' })
    await completeMediaUpload(owner.id, first.id)
    await processMediaUpload(first.id)
    const used = (await readTestMediaTranscript(first.id))?.duration_seconds ?? 0
    expect(used).toBeGreaterThan(0)
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_person_seconds: used,
    })
    try {
      const second = await createMediaUpload(owner.id, {
        content_type: 'audio/wav',
        content_length: Body.length,
      })
      await putS3Object({ Bucket, Key: `uploads/${second.id}`, Body, Tagging: 'pending=true' })
      await completeMediaUpload(owner.id, second.id)
      await processMediaUpload(second.id)
      expect((await readTestMediaTranscript(first.id))?.transcript_completed_at).toBeInstanceOf(
        Date,
      )
      expect((await readTestMediaTranscript(second.id))?.transcript_completed_at).toBeNull()
    } finally {
      restore()
    }
  })

  it('clears the transcript when the owner account is deleted', async () => {
    const { id, owner } = await convertedAudio()
    const deletion = await deleteUserForTest(owner, owner)
    await processUserDeletionPhaseBatch({
      requestId: deletion.requestId,
      userId: owner.id,
      processingAttemptId: deletion.processingAttemptId,
      phase: 'account-data',
      batchSize: 1,
    })
    expect(await readTestMediaTranscript(id)).toMatchObject({
      transcript_segments: null,
      transcript_completed_at: null,
    })
  })

  it('clears the transcript when the owner deletes the upload', async () => {
    const { id, owner } = await convertedAudio()
    await deleteMediaUpload(owner.id, id)
    expect(await readTestMediaTranscript(id)).toMatchObject({
      transcript_segments: null,
      transcript_completed_at: null,
    })
  })

  it('includes the owner transcript in the data export', async () => {
    const { id, owner } = await convertedAudio()
    const rows = []
    for await (const row of streamMediaUploads(owner.id)) rows.push(row)
    expect(rows).toEqual([expect.objectContaining({ id, transcript_segments: [] })])
  })

  it('recovers a converted upload whose transcript job was lost', async () => {
    const { id } = await convertedAudio()
    await resetTestMediaTranscript(id)
    const enqueue = vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
    await recoverMediaUploads()
    expect(enqueue).toHaveBeenCalledWith(id)
    await processMediaUpload(id)
    expect((await readTestMediaTranscript(id))?.transcript_completed_at).toBeInstanceOf(Date)
  })

  it('does not start a second transcription while a claim is fresh', async () => {
    const { id } = await convertedAudio()
    await holdTestMediaTranscriptClaim(id)
    await processMediaUpload(id)
    expect((await readTestMediaTranscript(id))?.transcript_completed_at).toBeNull()
  })

  it('does not transcribe while private media uploads are off', async () => {
    const { id } = await convertedAudio()
    await resetTestMediaTranscript(id)
    const restore = overrideDynamicConfigFieldsForTest(featureFlagsConfig, {
      privateMediaUploads: false,
    })
    try {
      await processMediaUpload(id)
      expect((await readTestMediaTranscript(id))?.transcript_completed_at).toBeNull()
    } finally {
      restore()
    }
  })

  it('leaves a withheld upload unpublished and retries later', async () => {
    const owner = await createTestUserDirect()
    const Bucket = await createTestS3Bucket('transcript-hold')
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
    vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
    const Body = await readFile(new URL('../fixtures/silent.wav', import.meta.url))
    const { id } = await createMediaUpload(owner.id, {
      content_type: 'audio/wav',
      content_length: Body.length,
    })
    await putS3Object({ Bucket, Key: `uploads/${id}`, Body, Tagging: 'pending=true' })
    await completeMediaUpload(owner.id, id)
    vi.spyOn(convert, 'conversionStatus').mockResolvedValueOnce('PROGRESSING')
    await processMediaUpload(id)
    await setTestUploadWithheld(id, true)
    await processMediaUpload(id)
    expect((await readTestMediaTranscript(id))?.transcript_completed_at).toBeNull()
    await expect(getMediaUpload(owner.id, id)).rejects.toMatchObject({ status: 404 })
  })
})

describe('transcript parsing', () => {
  it('accepts an empty segment list', () => {
    expect(
      parseTranscript({
        candidates: [{ content: { parts: [{ text: '{"segments":[]}' }] } }],
      }),
    ).toEqual([])
  })

  it('keeps speech and on-screen segments', () => {
    expect(
      parseTranscript({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: '{"segments":[{"start_ms":0,"end_ms":400,"kind":"speech","text":"hello"},{"start_ms":400,"end_ms":800,"kind":"onscreen","text":"title"}]}',
                },
              ],
            },
          },
        ],
      }),
    ).toEqual([
      { start_ms: 0, end_ms: 400, kind: 'speech', text: 'hello' },
      { start_ms: 400, end_ms: 800, kind: 'onscreen', text: 'title' },
    ])
  })

  it('rejects a response with no transcript text', () => {
    expect(() => parseTranscript({ candidates: [] })).toThrow('Invalid transcript')
  })

  it('rejects a payload with no segment list', () => {
    expect(() =>
      parseTranscript({
        candidates: [{ content: { parts: [{ text: '{"segments":null}' }] } }],
      }),
    ).toThrow('Invalid transcript')
  })

  it('rejects more segments than the stored limit', () => {
    const segments = Array.from({ length: 4001 }, () => ({
      start_ms: 0,
      end_ms: 1,
      kind: 'speech',
      text: 'a',
    }))
    expect(() =>
      parseTranscript({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ segments }) }] } }],
      }),
    ).toThrow('Invalid transcript')
  })

  it('rejects a segment that is not an object', () => {
    expect(() =>
      parseTranscript({
        candidates: [{ content: { parts: [{ text: '{"segments":[null]}' }] } }],
      }),
    ).toThrow('Invalid transcript')
  })

  it('rejects a segment with an invalid time, kind, or text', () => {
    const bad = [
      { start_ms: -1, end_ms: 1, kind: 'speech', text: 'a' },
      { start_ms: 2, end_ms: 1, kind: 'speech', text: 'a' },
      { start_ms: 0, end_ms: 1, kind: 'caption', text: 'a' },
      { start_ms: 0, end_ms: 1, kind: 'speech', text: 1 },
      { start_ms: 0, end_ms: 1, kind: 'speech', text: 'a'.repeat(2001) },
    ]
    for (const segment of bad) {
      expect(() =>
        parseTranscript({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ segments: [segment] }) }] } }],
        }),
      ).toThrow('Invalid transcript')
    }
  })
})
