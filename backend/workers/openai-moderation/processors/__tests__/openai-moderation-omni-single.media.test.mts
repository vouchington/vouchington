import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { createTestS3Bucket, putS3Object } from '@voucha/test-helpers/aws-emulator-s3'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { readTestMediaModeration } from '@voucha/test-helpers/entities/media-moderation'
import { OPENAI_MODERATION_MEDIA_JOB } from '@queues/background/enqueues/openai-moderation-jobs'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'
import * as moderationJobs from '@queues/openai-moderation/enqueues'
import {
  createMediaUpload,
  completeMediaUpload,
  getMediaUpload,
} from '../../../../services/images/media-uploads.mts'
import { processMediaUpload } from '../../../../services/images/process-media-upload.mts'
import { handleOpenAIModerationOmniSingleJob } from '../openai-moderation-omni-single.mts'

type OmniSingleJob = Parameters<typeof handleOpenAIModerationOmniSingleJob>[0]

describe('handleOpenAIModerationOmniSingleJob media', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('rejects a media job with no upload id', async () => {
    await expect(
      handleOpenAIModerationOmniSingleJob({
        name: OPENAI_MODERATION_MEDIA_JOB.name,
        data: {},
      } as OmniSingleJob),
    ).rejects.toThrow('Media job requires id in job.data')
  })

  it('moderates the named upload and leaves it unpublished', async () => {
    const owner = await createTestUserDirect()
    const Bucket = await createTestS3Bucket('moderation-job')
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
    vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
    vi.spyOn(moderationJobs, 'enqueueCreateMediaModeration').mockResolvedValue(null)
    const Body = await readFile(
      new URL('../../../../services/images/fixtures/silent.wav', import.meta.url),
    )
    const { id } = await createMediaUpload(owner.id, {
      content_type: 'audio/wav',
      content_length: Body.length,
    })
    await putS3Object({ Bucket, Key: `uploads/${id}`, Body, Tagging: 'pending=true' })
    await completeMediaUpload(owner.id, id)
    await processMediaUpload(id)
    await expect(
      handleOpenAIModerationOmniSingleJob({
        name: OPENAI_MODERATION_MEDIA_JOB.name,
        data: { id },
      } as OmniSingleJob),
    ).resolves.toEqual({ success: true })
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeInstanceOf(Date)
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })
})
