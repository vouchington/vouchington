import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { createOpenAIModerationResponse } from '@voucha/test-helpers/openai'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import {
  createTestS3Bucket,
  deleteS3Object,
  putS3Object,
} from '@voucha/test-helpers/aws-emulator-s3'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  countTestMediaModerationAudit,
  readTestMediaModeration,
  replaceTestMediaModerationLease,
  setTestMediaTranscriptSegments,
  setTestMediaTranscriptText,
} from '@voucha/test-helpers/entities/media-moderation'
import {
  runAfterPostgresWriteForTest,
  runBeforePostgresStatementForTest,
} from '@voucha/test-helpers/injected-failures'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'
import * as moderationJobs from '@queues/openai-moderation/enqueues'
import * as moderation from '../../../modules/openai-utils/moderate.mts'
import { imagesWorkConfig } from '../work-limits.mts'
import {
  createMediaUpload,
  completeMediaUpload,
  deleteMediaUpload,
  getMediaUpload,
} from '../media-uploads.mts'
import { processMediaUpload } from '../process-media-upload.mts'
import { processUserDeletionPhaseBatch } from '../../users/delete-phases.mts'
import { moderateMediaUpload } from '../../openai-moderation/media.mts'

const requestOpenAIModeration = vi.spyOn(moderation, 'requestOpenAIModeration')

async function converted(kind: 'audio' | 'video', posters: string[] = []) {
  const owner = await createTestUserDirect()
  const Bucket = await createTestS3Bucket('moderation')
  vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
  vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
  vi.spyOn(moderationJobs, 'enqueueCreateMediaModeration').mockResolvedValue(null)
  const file = kind === 'video' ? 'portrait.mp4' : 'silent.wav'
  const Body = await readFile(new URL(`../fixtures/${file}`, import.meta.url))
  const { id } = await createMediaUpload(owner.id, {
    content_type: kind === 'video' ? 'video/mp4' : 'audio/wav',
    content_length: Body.length,
  })
  await putS3Object({ Bucket, Key: `uploads/${id}`, Body, Tagging: 'pending=true' })
  await completeMediaUpload(owner.id, id)
  await processMediaUpload(id)
  for (const name of posters)
    await putS3Object({
      Bucket,
      Key: `derived/${id}/${name}`,
      Body: Buffer.from('poster'),
      ContentType: 'image/jpeg',
    })
  return { id, owner, Bucket }
}

function stubProvider(flagged = false) {
  vi.stubEnv('ENVIRONMENT', 'staging')
  requestOpenAIModeration.mockResolvedValue(createOpenAIModerationResponse(flagged))
}

describe('private media moderation', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
    requestOpenAIModeration.mockReset()
    vi.unstubAllEnvs()
    vi.mocked(imageJobs.enqueueMediaUpload).mockRestore()
    vi.mocked(moderationJobs.enqueueCreateMediaModeration).mockRestore()
  })

  it('leaves an unchecked upload unpublished', async () => {
    const { id, owner } = await converted('audio')
    expect(moderationJobs.enqueueCreateMediaModeration).toHaveBeenCalledWith(id)
    expect(await readTestMediaModeration(id)).toMatchObject({
      moderation_completed_at: null,
      moderation_results: null,
    })
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('leaves a failed check unpublished', async () => {
    const { id, owner } = await converted('audio')
    await setTestMediaTranscriptText(id, 'hello')
    vi.stubEnv('ENVIRONMENT', 'staging')
    requestOpenAIModeration.mockRejectedValue(new Error('moderation failed'))
    await expect(moderateMediaUpload(id)).rejects.toThrow('moderation failed')
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeNull()
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('leaves a timed-out check unpublished', async () => {
    const { id, owner } = await converted('audio')
    await setTestMediaTranscriptText(id, 'hello')
    vi.stubEnv('ENVIRONMENT', 'staging')
    requestOpenAIModeration.mockRejectedValue(new Error('moderation timed out'))
    await expect(moderateMediaUpload(id)).rejects.toThrow('moderation timed out')
    expect(requestOpenAIModeration).toHaveBeenCalledWith(
      expect.any(Array),
      'omni-moderation-latest',
      { timeoutMs: 10_000 },
    )
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeNull()
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('keeps a passed upload unpublished', async () => {
    const { id, owner } = await converted('audio')
    await setTestMediaTranscriptText(id, 'hello')
    stubProvider()
    await moderateMediaUpload(id)
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeInstanceOf(Date)
    expect((await readTestMediaModeration(id))?.moderation_flagged_at).toBeNull()
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('records a flagged upload and leaves it unpublished', async () => {
    const { id, owner } = await converted('audio')
    await setTestMediaTranscriptText(id, 'hello')
    stubProvider(true)
    await moderateMediaUpload(id)
    expect((await readTestMediaModeration(id))?.moderation_flagged_at).toBeInstanceOf(Date)
    expect(await countTestMediaModerationAudit(id)).toBe(1)
    await moderateMediaUpload(id)
    expect(await countTestMediaModerationAudit(id)).toBe(1)
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('leaves a flagged upload unfinished when the audit insert fails', async () => {
    const { id, owner } = await converted('audio')
    await setTestMediaTranscriptText(id, 'hello')
    stubProvider(true)
    const restore = runBeforePostgresStatementForTest('recordModeratorActions', async () => {
      throw new Error('audit insert failed')
    })
    try {
      await expect(moderateMediaUpload(id)).rejects.toThrow('audit insert failed')
    } finally {
      restore()
    }
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeNull()
    expect(await countTestMediaModerationAudit(id)).toBe(0)
    await moderateMediaUpload(id)
    expect(await countTestMediaModerationAudit(id)).toBe(1)
    expect((await readTestMediaModeration(id))?.moderation_flagged_at).toBeInstanceOf(Date)
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('writes no audit action when the moderation lease is lost', async () => {
    const { id, owner } = await converted('audio')
    await setTestMediaTranscriptText(id, 'hello')
    stubProvider(true)
    const restore = runAfterPostgresWriteForTest(async statement => {
      if (statement.includes('renewMediaModerationLease')) await replaceTestMediaModerationLease(id)
    })
    try {
      await moderateMediaUpload(id)
    } finally {
      restore()
    }
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeNull()
    expect(await countTestMediaModerationAudit(id)).toBe(0)
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('flags the upload when a later moderation request is flagged', async () => {
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_moderation_request_chars: 5,
    })
    try {
      const { id, owner } = await converted('audio')
      await setTestMediaTranscriptSegments(id, ['hello', 'there'])
      vi.stubEnv('ENVIRONMENT', 'staging')
      requestOpenAIModeration
        .mockResolvedValueOnce(createOpenAIModerationResponse(false))
        .mockResolvedValueOnce(createOpenAIModerationResponse(true))
      await moderateMediaUpload(id)
      expect(requestOpenAIModeration).toHaveBeenCalledTimes(2)
      expect((await readTestMediaModeration(id))?.moderation_flagged_at).toBeInstanceOf(Date)
      expect(await countTestMediaModerationAudit(id)).toBe(1)
      expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
    } finally {
      restore()
    }
  })

  it('sends at most the configured number of video frames', async () => {
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_moderation_frames: 1,
    })
    try {
      const { id, owner } = await converted('video', [
        'mobile-poster.0000000.jpg',
        'mobile-poster.0000001.jpg',
      ])
      stubProvider()
      await moderateMediaUpload(id)
      const frames = requestOpenAIModeration.mock.calls.flatMap(call =>
        (call[0] as Array<{ type: string }>).filter(part => part.type === 'image_url'),
      )
      expect(frames).toHaveLength(1)
      expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
    } finally {
      restore()
    }
  })

  it('fails closed when a video has no sampled frames', async () => {
    const { id, owner, Bucket } = await converted('video', ['mobile-poster.0000000.jpg'])
    await deleteS3Object(Bucket, `derived/${id}/mobile-poster.0000000.jpg`)
    vi.stubEnv('ENVIRONMENT', 'staging')
    await expect(moderateMediaUpload(id)).rejects.toThrow('Media moderation frames are missing')
    expect(requestOpenAIModeration).not.toHaveBeenCalled()
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeNull()
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('clears the recovery schedule after moderation finishes', async () => {
    const { id } = await converted('audio')
    expect((await readTestMediaModeration(id))?.next_attempt_at).toBeInstanceOf(Date)
    await moderateMediaUpload(id)
    expect((await readTestMediaModeration(id))?.next_attempt_at).toBeNull()
  })

  it('uses the local stand-in and still leaves the upload unpublished', async () => {
    const { id, owner } = await converted('audio')
    await moderateMediaUpload(id)
    expect(requestOpenAIModeration).not.toHaveBeenCalled()
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeInstanceOf(Date)
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('clears moderation when the owner deletes the upload', async () => {
    const { id, owner } = await converted('audio')
    await moderateMediaUpload(id)
    await deleteMediaUpload(owner.id, id)
    expect(await readTestMediaModeration(id)).toMatchObject({
      moderation_results: null,
      moderation_completed_at: null,
      moderation_flagged_at: null,
    })
  })

  it('clears moderation when the account is deleted', async () => {
    const { id, owner } = await converted('audio')
    await moderateMediaUpload(id)
    const deletion = await deleteUserForTest(owner, owner)
    for (let batch = 0; batch < 20; batch += 1) {
      const result = await processUserDeletionPhaseBatch({
        requestId: deletion.requestId,
        userId: owner.id,
        processingAttemptId: deletion.processingAttemptId,
        phase: 'account-data',
        batchSize: 10,
      })
      if (!result.hasMore) break
    }
    expect(await readTestMediaModeration(id)).toMatchObject({
      moderation_results: null,
      moderation_completed_at: null,
      moderation_flagged_at: null,
    })
  })
})
