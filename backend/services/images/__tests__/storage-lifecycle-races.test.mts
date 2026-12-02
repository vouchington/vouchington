import { createHash, randomBytes } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { S3Buckets } from '@modules/aws'
import { imageUploadsQueue } from '@queues/image-uploads/queues'
import {
  countPostImageRevisions,
  createTestUser,
  overrideDynamicConfigFieldsForTest,
  setImageHashAndProcessing,
  updateImageStatus,
} from '@voucha/test-helpers'
import {
  putS3Object,
  readS3ObjectBytes,
  s3ObjectExists,
} from '@voucha/test-helpers/aws-emulator-s3'
import {
  captureImageDeletionTransactions,
  createImageDeletionFixture,
  getNextTestImageDeletionRetirementPage,
} from '@voucha/test-helpers/image-deletion'
import { seedOwnedUploadCleanupStorage } from '@voucha/test-helpers/image-upload-cleanup-storage'
import { useMissingS3Bucket } from '@voucha/test-helpers/missing-s3-bucket'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import type { PrivateUser } from '@voucha/types/entities/user'
import { cleanupStagedUploadSource } from '../cleanup-staged-upload-source.mts'
import { completeImageUpload } from '../complete-upload.mts'
import { createImageUploadUrl } from '../create-upload-url.mts'
import { deleteImageById, processImageDeletionPage } from '../delete.mts'
import { getImageByAny, getImageById, getImageByIdFromPrimary } from '../get.mts'
import * as uploadStorage from '../s3-upload-lifecycle.mts'
import { imagesWorkConfig } from '../work-limits.mts'

function stageSource(imageId: string, bytes: Buffer) {
  return putS3Object({ Bucket: S3Buckets.imageUploads, Key: imageId, Body: bytes })
}

describe('lock-free image storage lifecycle races', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  beforeEach(async () => {
    vi.clearAllMocks()
    await imageUploadsQueue.obliterate({ force: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('preserves a replacement upload final object when stale failed-image cleanup resumes late', async () => {
    const bytes = Buffer.from(`failed lifecycle race ${randomBytes(16).toString('hex')}`)
    const hash = createHash('sha256').update(bytes).digest()
    const { image_id: failedImageId } = await createImageUploadUrl(user, {
      contentType: 'image/jpeg',
      contentLength: 1024,
    })
    await setImageHashAndProcessing(failedImageId, hash)
    await updateImageStatus(failedImageId, 'failed')
    await Promise.all([
      putS3Object({ Bucket: S3Buckets.imageUploads, Key: failedImageId, Body: 'failed source' }),
      putS3Object({ Bucket: S3Buckets.images, Key: failedImageId, Body: 'failed object' }),
    ])
    const { image_id: retryImageId } = await createImageUploadUrl(user, {
      contentType: 'image/jpeg',
      contentLength: 1024,
    })
    await stageSource(retryImageId, bytes)

    const cleanupPaused = Promise.withResolvers<void>()
    const resumeCleanup = Promise.withResolvers<void>()
    const deleteKnown = uploadStorage.deleteKnownImageStorageFromS3
    vi.spyOn(uploadStorage, 'deleteKnownImageStorageFromS3').mockImplementation(async image => {
      if (image.id === failedImageId) {
        cleanupPaused.resolve()
        await resumeCleanup.promise
      }
      return deleteKnown(image)
    })

    // Interleaving 1: stale terminal cleanup reads the failed row and pauses before S3 delete.
    const staleCleanup = cleanupStagedUploadSource(failedImageId)
    void staleCleanup.catch(() => undefined)
    try {
      await waitForRealGlideEvent(cleanupPaused.promise, 'stale failed-image cleanup pause')

      // Replacement deletes the failed row, claims sha_256, and promotes to its own immutable UUID key.
      await expect(completeImageUpload(user, retryImageId)).resolves.toMatchObject({
        id: retryImageId,
        s3_key: retryImageId,
      })
      await expect(readS3ObjectBytes(S3Buckets.images, retryImageId)).resolves.toEqual(bytes)
    } finally {
      resumeCleanup.resolve()
    }

    // Stale cleanup resumes after replacement finished: it removes only failedImageId's keys.
    await expect(staleCleanup).resolves.toBe(false)
    await expect(s3ObjectExists(S3Buckets.imageUploads, failedImageId)).resolves.toBe(false)
    await expect(s3ObjectExists(S3Buckets.images, failedImageId)).resolves.toBe(false)
    await expect(readS3ObjectBytes(S3Buckets.images, retryImageId)).resolves.toEqual(bytes)
    expect(await getImageById(retryImageId)).toMatchObject({ id: retryImageId, sha_256: hash })
  })

  it('preserves a re-uploaded image final object when stale pre-completion deletion cleanup resumes late', async () => {
    const bytes = Buffer.from(`deleted pre-completion race ${randomBytes(16).toString('hex')}`)
    const hash = createHash('sha256').update(bytes).digest()
    const { image_id: firstImageId } = await createImageUploadUrl(user, {
      contentType: 'image/jpeg',
      contentLength: 1024,
    })
    await setImageHashAndProcessing(firstImageId, hash)
    await Promise.all([
      stageSource(firstImageId, bytes),
      putS3Object({ Bucket: S3Buckets.images, Key: firstImageId, Body: bytes }),
    ])
    // Soft-delete before completion; fail the initial storage cleanup so upload_source_deleted_at stays NULL.
    const restoreUploads = useMissingS3Bucket('imageUploads')
    await deleteImageById(firstImageId)
    restoreUploads()
    expect(await getImageById(firstImageId, true)).toMatchObject({
      sha_256: hash,
      upload_source_deleted_at: null,
    })

    const stalePaused = Promise.withResolvers<void>()
    const resumeStale = Promise.withResolvers<void>()
    let pausedOnce = false
    const deleteKnown = uploadStorage.deleteKnownImageStorageFromS3
    vi.spyOn(uploadStorage, 'deleteKnownImageStorageFromS3').mockImplementation(async image => {
      if (image.id === firstImageId && !pausedOnce) {
        pausedOnce = true
        stalePaused.resolve()
        await resumeStale.promise
      }
      return deleteKnown(image)
    })

    // Interleaving 2: first terminal cleanup reads the deleted uncompleted row (sha_256 = hash) and pauses.
    const staleCleanup = cleanupStagedUploadSource(firstImageId)
    void staleCleanup.catch(() => undefined)
    let secondImageId!: string
    try {
      await waitForRealGlideEvent(stalePaused.promise, 'stale pre-completion cleanup pause')

      // A second cleanup finishes and releases firstImageId.sha_256 = NULL.
      await expect(cleanupStagedUploadSource(firstImageId)).resolves.toBe(true)
      expect((await getImageById(firstImageId, true))?.sha_256).toBeNull()

      // A new upload of the identical bytes claims sha_256 and promotes to its own immutable UUID key.
      const created = await createImageUploadUrl(user, {
        contentType: 'image/jpeg',
        contentLength: 1024,
      })
      secondImageId = created.image_id
      await stageSource(secondImageId, bytes)
      await expect(completeImageUpload(user, secondImageId)).resolves.toMatchObject({
        id: secondImageId,
        s3_key: secondImageId,
      })
    } finally {
      resumeStale.resolve()
    }

    // Stale cleanup resumes after the new upload promoted: it touches only firstImageId's keys.
    await expect(staleCleanup).resolves.toBe(false)
    await expect(readS3ObjectBytes(S3Buckets.images, secondImageId)).resolves.toEqual(bytes)
    expect(await getImageById(secondImageId)).toMatchObject({ id: secondImageId, sha_256: hash })
  })

  it('serializes concurrent deletion fences and pages without duplicate revisions or early storage cleanup', async () => {
    const fixture = await createImageDeletionFixture(3)
    const image = await getImageByIdFromPrimary(fixture.imageId)
    const storage = await seedOwnedUploadCleanupStorage([image!.id, image!.s3_key])
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, { deletion_page_size: 1 })
    const releaseAcknowledge = Promise.withResolvers<void>()
    try {
      await Promise.all([deleteImageById(fixture.imageId), deleteImageById(fixture.imageId)])
      await expect(getImageByAny(fixture.imageId)).resolves.toBeNull()

      const processed = new Set<string>()
      for (let remaining = fixture.postIds.length; remaining > 0; remaining--) {
        const data = await getNextTestImageDeletionRetirementPage(fixture.imageId, processed)
        await processImageDeletionPage(fixture.imageId, { retirement: data.retirement })
      }
      // The final retirement pass already processed post 0; posts 1 and 2 remain.
      await expect(Promise.all(fixture.postIds.map(countPostImageRevisions))).resolves.toEqual([
        1, 0, 0,
      ])
      // Pause call 1 while holding FOR NO KEY UPDATE on images for post 1, block call 2 on that
      // row lock, and hold call 1's acknowledgement until call 2 replays the committed receipt.
      const call1HoldingLock = Promise.withResolvers<void>()
      const releaseCall1Commit = Promise.withResolvers<void>()
      const call2EnteredLock = Promise.withResolvers<void>()
      const call1Capture = captureImageDeletionTransactions()
      const call2Capture = captureImageDeletionTransactions()
      const call1Begin: typeof call1Capture.beginTransaction = async (...args) => {
        const tx = await call1Capture.beginTransaction(...args)
        return new Proxy(tx, {
          async apply(target, thisArg, argumentsList: Parameters<typeof tx>) {
            const [input] = argumentsList
            const text = typeof input === 'string' ? input : input.text
            if (text.includes('/* processImageDeletionPage:advance */')) {
              call1HoldingLock.resolve()
              await releaseCall1Commit.promise
            }
            if (text.includes('/* processImageDeletionPage:acknowledge */')) {
              await releaseAcknowledge.promise
            }
            return Reflect.apply(target, thisArg, argumentsList)
          },
        })
      }
      const call2Begin: typeof call2Capture.beginTransaction = async (...args) => {
        const tx = await call2Capture.beginTransaction(...args)
        return new Proxy(tx, {
          async apply(target, thisArg, argumentsList: Parameters<typeof tx>) {
            const [input] = argumentsList
            const text = typeof input === 'string' ? input : input.text
            if (text.includes('/* processImageDeletionPage:lock */')) {
              call2EnteredLock.resolve()
            }
            if (text.includes('/* processImageDeletionPage:acknowledge */')) {
              releaseAcknowledge.resolve()
            }
            return Reflect.apply(target, thisArg, argumentsList)
          },
        })
      }
      const first = processImageDeletionPage(fixture.imageId, {
        retirement: { family: 'complete' },
        beginTransaction: call1Begin,
      })
      void first.catch(() => undefined)
      let second: Promise<void> | undefined
      try {
        await call1HoldingLock.promise
        second = processImageDeletionPage(fixture.imageId, {
          retirement: { family: 'complete' },
          beginTransaction: call2Begin,
        })
        await call2EnteredLock.promise
      } finally {
        releaseCall1Commit.resolve()
      }
      await Promise.all([first, second!])
      await expect(Promise.all(fixture.postIds.map(countPostImageRevisions))).resolves.toEqual([
        1, 1, 0,
      ])
      await expect(storage.deleted()).resolves.toEqual([])

      await processImageDeletionPage(fixture.imageId, { retirement: { family: 'complete' } })
      await expect(Promise.all(fixture.postIds.map(countPostImageRevisions))).resolves.toEqual([
        1, 1, 1,
      ])
      await expect(storage.deleted()).resolves.toContainEqual({
        Bucket: storage.buckets.images,
        Key: fixture.imageId,
      })
    } finally {
      releaseAcknowledge.resolve()
      restore()
    }
  })
})
