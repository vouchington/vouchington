import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { completedUpload } from '@voucha/test-helpers/entities/copyright-uploads'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import {
  finishTestMediaTranscript,
  readTestMediaModeration,
} from '@voucha/test-helpers/entities/media-moderation'
import { OPENAI_MODERATION_MEDIA_JOB } from '@queues/background/enqueues/openai-moderation-jobs'
import { getMediaUpload } from '../../../../services/images/media-uploads.mts'
import { handleOpenAIModerationOmniSingleJob } from '../openai-moderation-omni-single.mts'

type OmniSingleJob = Parameters<typeof handleOpenAIModerationOmniSingleJob>[0]

describe('handleOpenAIModerationOmniSingleJob media', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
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
    const id = await completedUpload(owner.id, 'audio/wav', Buffer.alloc(32))
    await finishTestMediaTranscript(id)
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
