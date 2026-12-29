import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  approveTestPost,
  countPostImageRevisions,
  getImageModerationState,
  markImageDeleted,
  markImageQuarantinePending,
  markTestImageUploadStaged,
  getPostModerationResetState,
  overrideDynamicConfigFieldsForTest,
  readAllQueueJobs,
} from '@voucha/test-helpers'
import {
  captureImageDeletionTransactions,
  createImageDeletionFixture,
  failingImageDeletionAcknowledgement,
  failingImageDeletionTransaction,
  getNextTestImageDeletionRetirementPage,
  readImageDeletionPostOutcome,
  quarantineBeforeImageDeletionTransaction,
} from '@voucha/test-helpers/image-deletion'
import { seedOwnedUploadCleanupStorage } from '@voucha/test-helpers/image-upload-cleanup-storage'
import { backgroundQueue as entitiesListeners } from '@voucha/test-helpers/shared-background-queue'
import {
  IMAGE_DELETION_PAGE_JOB,
  type ImageDeletionPageData,
} from '@queues/background/enqueues/image-deletion-jobs'
import { ENTITY_LISTENERS_POST_UPDATED_JOB } from '@queues/background/enqueues/entity-listeners-jobs'
import { background } from '@queues/background/queues'
import { deleteImageById, processImageDeletionPage } from './delete.mts'
import { getImageByAny, getImageByIdFromPrimary } from './get.mts'
import { imagesWorkConfig } from './work-limits.mts'
import { cleanupStagedUploadSources } from './cleanup-staged-upload-source.mts'
import { getPostByAnyCached } from '@services/posts/get-cached'
import { withEntityListenerCompletion } from '@voucha/test-helpers/entity-listener-completion'

describe('paged image deletion', () => {
  afterEach(() => vi.restoreAllMocks())

  it('invalidates a warmed post cache after the deletion reset is committed', async () => {
    const fixture = await createImageDeletionFixture(1)
    const postId = fixture.postIds[0]!
    await expect(getPostByAnyCached(postId)).resolves.toMatchObject({
      clearance_status: 'approved',
    })
    await deleteImageById(fixture.imageId)
    const retirement = (await readAllQueueJobs(background)).find(
      job =>
        job.name === IMAGE_DELETION_PAGE_JOB.name &&
        (job.data as ImageDeletionPageData).imageId === fixture.imageId &&
        (job.data as ImageDeletionPageData).retirement?.family === 'post',
    )
    expect(retirement).toBeDefined()
    await withEntityListenerCompletion([{ jobName: 'processPostUpdated', entityId: postId }], () =>
      processImageDeletionPage(fixture.imageId, {
        retirement: (retirement!.data as ImageDeletionPageData).retirement,
      }),
    )
    await expect(getPostByAnyCached(postId)).resolves.toMatchObject({
      clearance_status: 'pending',
      images: [],
    })
    await expect(countPostImageRevisions(postId)).resolves.toBe(1)
  })

  it('preserves quarantine reconciliation when a stale lookup races quarantine admission', async () => {
    const fixture = await createImageDeletionFixture(1)
    const before = await getPostModerationResetState(fixture.postIds[0]!)
    const image = await getImageByIdFromPrimary(fixture.imageId)
    const storage = await seedOwnedUploadCleanupStorage([
      image!.id,
      image!.s3_key,
      image!.sha_256!.toString('hex'),
    ])
    await deleteImageById(fixture.imageId, {
      beginTransaction: quarantineBeforeImageDeletionTransaction(fixture.imageId),
    })
    await expect(getImageModerationState(fixture.imageId)).resolves.toMatchObject({
      deleted_at: null,
      quarantine_pending_at: expect.any(Date),
    })
    await expect(getImageByAny(fixture.imageId)).resolves.toBeNull()
    await expect(getPostModerationResetState(fixture.postIds[0]!)).resolves.toEqual(before)
    await expect(countPostImageRevisions(fixture.postIds[0]!)).resolves.toBe(0)
    await expect(storage.deleted()).resolves.toEqual([])
  })

  it('retains source storage and post state for a soft-deleted unconfirmed quarantine', async () => {
    const fixture = await createImageDeletionFixture(1)
    const before = await getPostModerationResetState(fixture.postIds[0]!)
    const image = await getImageByIdFromPrimary(fixture.imageId)
    const storage = await seedOwnedUploadCleanupStorage([
      image!.id,
      image!.s3_key,
      image!.sha_256!.toString('hex'),
    ])
    await markImageQuarantinePending(fixture.imageId)
    await markImageDeleted(fixture.imageId)
    await expect(processImageDeletionPage(fixture.imageId)).rejects.toThrow(
      'Image quarantine copy is not confirmed',
    )
    await expect(getImageByAny(fixture.imageId)).resolves.toBeNull()
    await expect(getPostModerationResetState(fixture.postIds[0]!)).resolves.toEqual(before)
    await expect(countPostImageRevisions(fixture.postIds[0]!)).resolves.toBe(0)
    await expect(storage.deleted()).resolves.toEqual([])
  })

  it('replays committed listener receipts under a smaller limit without a second post reset', async () => {
    const fixture = await createImageDeletionFixture()
    const image = await getImageByIdFromPrimary(fixture.imageId)
    const storage = await seedOwnedUploadCleanupStorage([
      image!.id,
      image!.s3_key,
      image!.sha_256!.toString('hex'),
    ])
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, { deletion_page_size: 2 })
    try {
      await deleteImageById(fixture.imageId)
      const processed = new Set<string>()
      for (let page = 0; page < Math.ceil(fixture.postIds.length / 2) - 1; page++) {
        const data = await getNextTestImageDeletionRetirementPage(fixture.imageId, processed)
        await processImageDeletionPage(fixture.imageId, { retirement: data.retirement })
      }
      const finalRetirement = await getNextTestImageDeletionRetirementPage(
        fixture.imageId,
        processed,
      )
      await expect(
        processImageDeletionPage(fixture.imageId, {
          retirement: finalRetirement.retirement,
          beginTransaction: failingImageDeletionAcknowledgement(),
        }),
      ).rejects.toThrow('injected deletion admission acknowledgement failure')
      await expect(Promise.all(fixture.postIds.map(countPostImageRevisions))).resolves.toEqual([
        1, 1, 0,
      ])
      // A verdict reached after the committed deletion must survive a late listener replay.
      await approveTestPost(fixture.postIds[0]!)
      const committed = await Promise.all(
        fixture.postIds.slice(0, 2).map(getPostModerationResetState),
      )
      restore()
      const restoreSmaller = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
        deletion_page_size: 1,
      })
      try {
        await processImageDeletionPage(fixture.imageId, { retirement: { family: 'complete' } })
        const partialAdmission = await background.getJob(
          `image-deletion-${fixture.imageId}-${fixture.postIds[1]!}-${fixture.postIds[0]!}-retirement-complete-start`,
        )
        expect(partialAdmission).toMatchObject({
          data: { cursor: fixture.postIds[1], admittedThrough: fixture.postIds[0] },
        })
        await processImageDeletionPage(fixture.imageId, { retirement: { family: 'complete' } })
        await expect(Promise.all(fixture.postIds.map(countPostImageRevisions))).resolves.toEqual([
          1, 1, 0,
        ])
        await expect(
          Promise.all(fixture.postIds.slice(0, 2).map(getPostModerationResetState)),
        ).resolves.toEqual(committed)
        await expect(storage.deleted()).resolves.toEqual([])
        await processImageDeletionPage(fixture.imageId, { retirement: { family: 'complete' } })
        await expect(Promise.all(fixture.postIds.map(countPostImageRevisions))).resolves.toEqual([
          1, 1, 1,
        ])
        const image = await getImageByIdFromPrimary(fixture.imageId, true)
        await expect(storage.deleted()).resolves.toContainEqual({
          Bucket: storage.buckets.images,
          Key: image!.s3_key,
        })
      } finally {
        restoreSmaller()
      }
    } finally {
      restore()
    }
  })

  it('keeps a failed middle page fenced, resumes without resetting completed posts, and matches one-page deletion', async () => {
    const paged = await createImageDeletionFixture()
    const baseline = await createImageDeletionFixture()
    const revisionCounts = () => Promise.all(paged.postIds.map(countPostImageRevisions))
    await markTestImageUploadStaged(paged.imageId)
    const images = await Promise.all(
      [paged, baseline].map(fixture => getImageByIdFromPrimary(fixture.imageId)),
    )
    const storage = await seedOwnedUploadCleanupStorage(
      images.flatMap(image => [image!.id, image!.s3_key, image!.sha_256!.toString('hex')]),
    )
    const transactions = captureImageDeletionTransactions()
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, { deletion_page_size: 1 })
    try {
      await deleteImageById(paged.imageId, { beginTransaction: transactions.beginTransaction })
      await expect(revisionCounts()).resolves.toEqual([0, 0, 0])
      const processed = new Set<string>()
      for (let remaining = paged.postIds.length; remaining > 0; remaining--) {
        const data = await getNextTestImageDeletionRetirementPage(paged.imageId, processed)
        await processImageDeletionPage(paged.imageId, {
          retirement: data.retirement,
          beginTransaction: transactions.beginTransaction,
        })
      }
      expect(transactions.statements[0]!.join('\n')).not.toMatch(/FROM posts\b|UPDATE posts\b/i)
      await expect(getImageByAny(paged.imageId)).resolves.toBeNull()
      await expect(revisionCounts()).resolves.toEqual([1, 0, 0])
      const firstPageState = await getPostModerationResetState(paged.postIds[0]!)
      await expect(storage.deleted()).resolves.toEqual([])
      const continuation = await background.getJob(
        `image-deletion-${paged.imageId}-${paged.postIds[0]!}-${paged.postIds[0]!}-retirement-complete-start`,
      )
      expect(continuation).toMatchObject({
        data: { imageId: paged.imageId, cursor: paged.postIds[0] },
      })

      await expect(
        processImageDeletionPage(paged.imageId, {
          beginTransaction: failingImageDeletionTransaction(),
          retirement: { family: 'complete' },
        }),
      ).rejects.toThrow('injected middle deletion page failure')
      await expect(cleanupStagedUploadSources([paged.imageId])).resolves.toBe(0)
      await expect(getImageByAny(paged.imageId)).resolves.toBeNull()
      await expect(revisionCounts()).resolves.toEqual([1, 0, 0])
      await expect(storage.deleted()).resolves.toEqual([])

      await processImageDeletionPage(paged.imageId, { retirement: { family: 'complete' } })
      await expect(revisionCounts()).resolves.toEqual([1, 1, 0])
      await expect(getPostModerationResetState(paged.postIds[0]!)).resolves.toEqual(firstPageState)
      await expect(storage.deleted()).resolves.toEqual([])
      const pageJobs = (await readAllQueueJobs(entitiesListeners)).filter(
        job =>
          job.name === ENTITY_LISTENERS_POST_UPDATED_JOB.name &&
          paged.postIds.includes((job.data as { id: string }).id),
      )
      expect(pageJobs.map(job => (job.data as { id: string }).id).toSorted()).toEqual(
        paged.postIds.slice(0, 2),
      )

      await processImageDeletionPage(paged.imageId, { retirement: { family: 'complete' } })
      await processImageDeletionPage(paged.imageId, { retirement: { family: 'complete' } })
      await expect(revisionCounts()).resolves.toEqual([1, 1, 1])
      const completed = await Promise.all(paged.postIds.map(getPostModerationResetState))
      await processImageDeletionPage(paged.imageId, { retirement: { family: 'complete' } })
      await expect(Promise.all(paged.postIds.map(getPostModerationResetState))).resolves.toEqual(
        completed,
      )
      const image = await getImageByIdFromPrimary(paged.imageId, true)
      await expect(storage.deleted()).resolves.toContainEqual({
        Bucket: storage.buckets.images,
        Key: image!.s3_key,
      })

      restore()
      const restoreBaseline = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
        deletion_page_size: 3,
      })
      try {
        await deleteImageById(baseline.imageId)
        const retirement = (await readAllQueueJobs(background)).find(
          job =>
            job.name === IMAGE_DELETION_PAGE_JOB.name &&
            (job.data as ImageDeletionPageData).imageId === baseline.imageId &&
            (job.data as ImageDeletionPageData).retirement?.family === 'post',
        )
        expect(retirement).toBeDefined()
        const batch = captureImageDeletionTransactions()
        await processImageDeletionPage(baseline.imageId, {
          beginTransaction: batch.beginTransaction,
          retirement: (retirement!.data as ImageDeletionPageData).retirement,
        })
        for (const operation of [
          'resetPostClearance:advanceVersion',
          '/* resetPostClearance */',
          'getPostModerationInputs',
          'processImageDeletionPage:rehash',
          'processImageDeletionPage:revisions',
        ]) {
          const matches = batch.statements.flat().filter(sql => sql.includes(operation))
          expect(matches).toHaveLength(1)
        }
        await expect(Promise.all(baseline.postIds.map(countPostImageRevisions))).resolves.toEqual([
          1, 1, 1,
        ])
        await expect(Promise.all(paged.postIds.map(readImageDeletionPostOutcome))).resolves.toEqual(
          await Promise.all(baseline.postIds.map(readImageDeletionPostOutcome)),
        )
      } finally {
        restoreBaseline()
      }
    } finally {
      restore()
    }
  })
})
