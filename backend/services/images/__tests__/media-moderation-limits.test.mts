import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { createOpenAIModerationResponse } from '@voucha/test-helpers/openai'
import { createTestS3Bucket, putS3Object } from '@voucha/test-helpers/aws-emulator-s3'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  readTestMediaModeration,
  setTestMediaTranscriptSegments,
} from '@voucha/test-helpers/entities/media-moderation'
import { featureFlagsConfig } from '@services/feature-flags/config'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'
import * as moderationJobs from '@queues/openai-moderation/enqueues'
import * as moderation from '../../../modules/openai-utils/moderate.mts'
import { imagesWorkConfig } from '../work-limits.mts'
import * as mediaStorage from '../media-storage.mts'
import {
  createMediaUpload,
  completeMediaUpload,
  deleteMediaUpload,
  getMediaUpload,
} from '../media-uploads.mts'
import { processMediaUpload } from '../process-media-upload.mts'
import { moderateMediaUpload } from '../../openai-moderation/media.mts'

const requestOpenAIModeration = vi.spyOn(moderation, 'requestOpenAIModeration')

async function converted(kind: 'audio' | 'video', posters: string[] = []) {
  const owner = await createTestUserDirect()
  const Bucket = await createTestS3Bucket('moderation-limits')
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
  return { id, owner }
}

describe('private media moderation limits', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
    requestOpenAIModeration.mockReset()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.mocked(imageJobs.enqueueMediaUpload).mockRestore()
    vi.mocked(moderationJobs.enqueueCreateMediaModeration).mockRestore()
  })

  it('defers moderation while private media uploads are off', async () => {
    const { id, owner } = await converted('audio')
    const restore = overrideDynamicConfigFieldsForTest(featureFlagsConfig, {
      privateMediaUploads: false,
    })
    const scheduled = (await readTestMediaModeration(id))?.next_attempt_at
    try {
      await moderateMediaUpload(id)
      expect(requestOpenAIModeration).not.toHaveBeenCalled()
      expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeNull()
      expect((await readTestMediaModeration(id))?.next_attempt_at?.getTime()).toBeGreaterThan(
        scheduled!.getTime(),
      )
      expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
    } finally {
      restore()
    }
  })

  it('stops retrying after the moderation attempt cap', async () => {
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_moderation_attempts: 1,
    })
    try {
      const { id, owner } = await converted('audio')
      await setTestMediaTranscriptSegments(id, ['hello'])
      vi.stubEnv('ENVIRONMENT', 'staging')
      requestOpenAIModeration.mockRejectedValue(new Error('moderation failed'))
      await expect(moderateMediaUpload(id)).rejects.toThrow('moderation failed')
      await moderateMediaUpload(id)
      expect(requestOpenAIModeration).toHaveBeenCalledTimes(1)
      expect(await readTestMediaModeration(id)).toMatchObject({
        moderation_attempts: 1,
        moderation_completed_at: null,
        next_attempt_at: null,
      })
      expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
    } finally {
      restore()
    }
  })

  it('finishes an empty transcript without calling the provider', async () => {
    const { id, owner } = await converted('audio')
    await setTestMediaTranscriptSegments(id, [''])
    vi.stubEnv('ENVIRONMENT', 'staging')
    await moderateMediaUpload(id)
    expect(requestOpenAIModeration).not.toHaveBeenCalled()
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeInstanceOf(Date)
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('sends local video frame bytes to moderation', async () => {
    const { id, owner } = await converted('video', ['mobile-poster.0000000.jpg'])
    vi.stubEnv('ENVIRONMENT', 'staging')
    requestOpenAIModeration.mockResolvedValue(createOpenAIModerationResponse(false))
    vi.stubGlobal('vouchaLocalS3', { options: { region: 'us-west-2' } })
    await moderateMediaUpload(id)
    const frames = requestOpenAIModeration.mock.calls.flatMap(call =>
      (call[0] as Array<{ type: string; image_url?: { url: string } }>).filter(
        part => part.type === 'image_url',
      ),
    )
    expect(frames).toEqual([
      {
        type: 'image_url',
        image_url: { url: `data:image/jpeg;base64,${Buffer.from('poster').toString('base64')}` },
      },
    ])
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeInstanceOf(Date)
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })

  it('splits a transcript segment that is longer than the request limit', async () => {
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_moderation_request_chars: 5,
    })
    try {
      const { id, owner } = await converted('audio')
      await setTestMediaTranscriptSegments(id, ['hello!'])
      vi.stubEnv('ENVIRONMENT', 'staging')
      requestOpenAIModeration.mockResolvedValue(createOpenAIModerationResponse(false))
      await moderateMediaUpload(id)
      const texts = requestOpenAIModeration.mock.calls.map(call =>
        (call[0] as Array<{ type: string; text?: string }>)
          .filter(part => part.type === 'text')
          .map(part => part.text),
      )
      expect(texts).toEqual([['hello'], ['!']])
      expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeInstanceOf(Date)
      expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
    } finally {
      restore()
    }
  })

  it('signs each video frame after the transcript requests', async () => {
    const { id, owner } = await converted('video', ['mobile-poster.0000000.jpg'])
    await setTestMediaTranscriptSegments(id, ['hello'])
    vi.stubEnv('ENVIRONMENT', 'staging')
    requestOpenAIModeration.mockResolvedValue(createOpenAIModerationResponse(false))
    const sign = vi.spyOn(mediaStorage, 'getMediaModerationUrl')
    try {
      await moderateMediaUpload(id)
      expect(sign).toHaveBeenCalled()
      expect(requestOpenAIModeration.mock.invocationCallOrder[0]).toBeLessThan(
        sign.mock.invocationCallOrder[0]!,
      )
      expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeInstanceOf(Date)
      expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
    } finally {
      sign.mockRestore()
    }
  })

  it('keeps the deletion schedule when the owner deletes during the last failed check', async () => {
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_moderation_attempts: 1,
    })
    try {
      const { id, owner } = await converted('audio')
      await setTestMediaTranscriptSegments(id, ['hello'])
      vi.stubEnv('ENVIRONMENT', 'staging')
      requestOpenAIModeration.mockImplementation(async () => {
        await deleteMediaUpload(owner.id, id)
        throw new Error('moderation failed')
      })
      await expect(moderateMediaUpload(id)).rejects.toThrow('moderation failed')
      expect((await readTestMediaModeration(id))?.next_attempt_at).toBeInstanceOf(Date)
    } finally {
      restore()
    }
  })
})
