import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { createTestS3Bucket, putS3Object } from '@voucha/test-helpers/aws-emulator-s3'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { readTestMediaModeration } from '@voucha/test-helpers/entities/media-moderation'
import {
  createCopyrightRestorationHoldFixture,
  createCounterNoticeRestoreIntent,
} from '@voucha/test-helpers/copyright-restoration-hold-fixtures'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'
import * as moderationJobs from '@queues/openai-moderation/enqueues'
import { acceptCopyrightNoticeAndImposeRestriction } from '../../copyright-notices/restrictions.mts'
import { processCopyrightActionIntent } from '../../copyright-notices/action-delivery-process.mts'
import { createMediaUpload, completeMediaUpload, getMediaUpload } from '../media-uploads.mts'
import { processMediaUpload } from '../process-media-upload.mts'
import { moderateMediaUpload } from '../../openai-moderation/media.mts'

describe('private media moderation after copyright restore', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.mocked(imageJobs.enqueueMediaUpload).mockRestore()
    vi.mocked(moderationJobs.enqueueCreateMediaModeration).mockRestore()
  })

  it('schedules moderation again when a withheld upload is restored', async () => {
    const owner = await createTestUserDirect()
    const Bucket = await createTestS3Bucket('moderation-restore')
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
    vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
    vi.spyOn(moderationJobs, 'enqueueCreateMediaModeration').mockResolvedValue(null)
    const Body = await readFile(new URL('../fixtures/silent.wav', import.meta.url))
    const { id } = await createMediaUpload(owner.id, {
      content_type: 'audio/wav',
      content_length: Body.length,
    })
    await putS3Object({ Bucket, Key: `uploads/${id}`, Body, Tagging: 'pending=true' })
    await completeMediaUpload(owner.id, id)
    await processMediaUpload(id)
    const { notice, aggregate, assessment, moderator } =
      await createCopyrightRestorationHoldFixture(1, undefined, id, owner)
    const targetId = aggregate.targets[0]!.id
    const restriction = await acceptCopyrightNoticeAndImposeRestriction({
      noticeId: notice.id,
      targetId,
      assessmentId: assessment.id,
      imposedAt: new Date('2026-07-01T12:00:00.000Z'),
      imposedById: moderator.id,
    })
    const withhold = (await getCopyrightNoticePrivateAggregate(notice.id))!.actionIntents.find(
      row => row.action === 'withhold',
    )!
    expect(await processCopyrightActionIntent(withhold.id)).toBe('applied')
    await processMediaUpload(id)
    await moderateMediaUpload(id)
    expect(await readTestMediaModeration(id)).toMatchObject({
      moderation_completed_at: null,
      next_attempt_at: null,
    })
    const { now, restore } = await createCounterNoticeRestoreIntent({
      claimant: owner,
      moderator,
      noticeId: notice.id,
      targetId,
      restrictionId: restriction.id,
      placementRevision: 0,
    })
    expect(await processCopyrightActionIntent(restore.id, now)).toBe('applied')
    expect((await readTestMediaModeration(id))?.next_attempt_at).toBeInstanceOf(Date)
    await moderateMediaUpload(id)
    expect((await readTestMediaModeration(id))?.moderation_completed_at).toBeInstanceOf(Date)
    expect(await getMediaUpload(owner.id, id)).toEqual({ id, status: 'complete' })
  })
})
