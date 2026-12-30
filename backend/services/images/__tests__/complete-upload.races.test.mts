import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { S3Buckets, S3ImagesClient } from '@modules/aws'
import {
  createTestUser,
  insertPendingTestImage,
  markImageDeleted,
  setImageHashAndProcessing,
  updateImageStatus,
} from '@voucha/test-helpers'
import {
  putS3Object,
  readS3ObjectBytes,
  s3ObjectExists,
} from '@voucha/test-helpers/aws-emulator-s3'
import { useMissingS3Bucket } from '@voucha/test-helpers/missing-s3-bucket'
import { createImageUploadUrl } from '../create-upload-url.mts'
import { completeImageUpload } from '../complete-upload.mts'
import { cleanupStagedUploadSources } from '../cleanup-staged-upload-source.mts'
import * as digestModule from '../complete-upload-digest.mts'
import { replaceFailedImage } from '../complete-upload-digest.mts'
import { claimImageUpload } from '../complete-upload-state.mts'
import { deleteImageById } from '../delete.mts'
import * as imageReads from '../get.mts'
import { getImageById } from '../get.mts'
import { deriveUploadStatus } from '../get-upload-state.mts'
import * as uploadStorage from '../s3-upload-lifecycle.mts'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { imageUploadsQueue } from '@queues/image-uploads/queues'
import { createHash, randomBytes } from 'node:crypto'
import type { PrivateUser } from '@voucha/types/entities/user'

function stageSource(imageId: string, bytes: Buffer) {
  return putS3Object({ Bucket: S3Buckets.imageUploads, Key: imageId, Body: bytes })
}

/** A failed upload that owns `hash`, with its staged source and delivery alias still stored. */
async function insertFailedOwner(userId: string, hash: Buffer) {
  const failedImageId = await insertPendingTestImage(userId)
  await setImageHashAndProcessing(failedImageId, hash)
  await updateImageStatus(failedImageId, 'failed')
  await Promise.all([
    putS3Object({ Bucket: S3Buckets.imageUploads, Key: failedImageId, Body: 'failed source' }),
    putS3Object({ Bucket: S3Buckets.images, Key: failedImageId, Body: 'failed alias' }),
  ])
  return failedImageId
}

describe('completeImageUpload - duplicate recovery and races', () => {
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

  it('allows a fresh upload when an older matching upload failed', async () => {
    const bytes = Buffer.from(`retry image data ${randomBytes(16).toString('hex')}`)
    const failedImageId = await insertFailedOwner(
      user.id,
      createHash('sha256').update(bytes).digest(),
    )
    const { image_id: retryImageId } = await createImageUploadUrl(user, {
      contentType: 'image/jpeg',
      contentLength: 1024,
    })
    await stageSource(retryImageId, bytes)

    const result = await completeImageUpload(user, retryImageId)

    expect(result.id).toBe(retryImageId)
    expect(deriveUploadStatus(result)).toBe('processing')
    expect(await getImageById(failedImageId)).toBeNull()
    await expect(s3ObjectExists(S3Buckets.imageUploads, failedImageId)).resolves.toBe(false)
    // replaceFailedImage never deletes S3Buckets.images (other uploaders may share the object).
    await expect(s3ObjectExists(S3Buckets.imageUploads, retryImageId)).resolves.toBe(false)
    await expect(readS3ObjectBytes(S3Buckets.images, result.s3_key)).resolves.toEqual(bytes)
    const replacementJobs = await imageUploadsQueue.searchJobs({ data: { id: retryImageId } })
    expect(replacementJobs).toHaveLength(1)
  })

  it('retains a failed duplicate row when its source cannot be deleted', async () => {
    const bytes = Buffer.from(`failed duplicate cleanup ${randomBytes(16).toString('hex')}`)
    const hash = createHash('sha256').update(bytes).digest()
    const failedImageId = await insertFailedOwner(user.id, hash)
    const { image_id: retryImageId } = await createImageUploadUrl(user, {
      contentType: 'image/jpeg',
      contentLength: 1024,
    })
    await stageSource(retryImageId, bytes)
    // The retry has already read its own source when it looks up the digest owner; the failed
    // owner's source deletion then meets a missing staging bucket.
    let restoreUploads: (() => void) | undefined
    const realGetImageByUploaderAndHash = imageReads.getImageByUploaderAndHash
    vi.spyOn(imageReads, 'getImageByUploaderAndHash').mockImplementation(async (...args) => {
      const image = await realGetImageByUploaderAndHash(...args)
      if (image?.id === failedImageId) restoreUploads ??= useMissingS3Bucket('imageUploads')
      return image
    })

    await expect(completeImageUpload(user, retryImageId)).rejects.toMatchObject({
      name: 'NoSuchBucket',
    })
    restoreUploads?.()

    expect(await getImageById(failedImageId)).not.toBeNull()
    await expect(s3ObjectExists(S3Buckets.imageUploads, failedImageId)).resolves.toBe(true)
    const retry = await getImageById(retryImageId)
    expect(retry && deriveUploadStatus(retry)).toBe('failed')
  })

  it('marks a claimed upload as failed when its staged source is missing', async () => {
    const imageId = await insertPendingTestImage(user.id)

    const error = await completeImageUpload(user, imageId)
      .then(() => undefined)
      .catch((err: unknown) => err as Error)

    expect(error).toMatchObject({ name: 'NoSuchKey' })
    const failed = await getImageById(imageId)
    expect(failed && deriveUploadStatus(failed)).toBe('failed')
    expect(failed?.upload_error).toBe(error?.message)
  })

  it('recovers the winning image when digest persistence races', async () => {
    const bytes = Buffer.from(`digest race ${randomBytes(16).toString('hex')}`)
    const firstImageId = await insertPendingTestImage(user.id)
    const secondImageId = await insertPendingTestImage(user.id)
    await Promise.all([stageSource(firstImageId, bytes), stageSource(secondImageId, bytes)])

    const results = await Promise.all([
      completeImageUpload(user, firstImageId),
      completeImageUpload(user, secondImageId),
    ])
    expect(results[0].id).toBe(results[1].id)
    expect([firstImageId, secondImageId]).toContain(results[0].id)
    const loserId = results[0].id === firstImageId ? secondImageId : firstImageId
    expect(await getImageById(loserId)).toBeNull()
    await expect(s3ObjectExists(S3Buckets.imageUploads, loserId)).resolves.toBe(false)
  })

  it('reuses the winner when failed-image replacements race', async () => {
    const bytes = Buffer.from(`replacement race ${randomBytes(16).toString('hex')}`)
    const failedImageId = await insertFailedOwner(
      user.id,
      createHash('sha256').update(bytes).digest(),
    )
    const incomingIds = await Promise.all([
      insertPendingTestImage(user.id),
      insertPendingTestImage(user.id),
    ])
    await Promise.all(incomingIds.map(imageId => stageSource(imageId, bytes)))

    const replacements = await Promise.all(
      incomingIds.map(imageId => completeImageUpload(user, imageId)),
    )

    expect(replacements[0].id).toBe(replacements[1].id)
    expect(incomingIds).toContain(replacements[0].id)
    expect(await getImageById(failedImageId)).toBeNull()
    const loserId = incomingIds.find(id => id !== replacements[0].id)
    expect(loserId && (await getImageById(loserId))).toBeNull()
    await expect(s3ObjectExists(S3Buckets.imageUploads, loserId!)).resolves.toBe(false)
  })

  it('cleans another losing replacement while the first loser is deleting its staging object', async () => {
    const bytes = Buffer.from(`parallel replacement cleanup ${randomBytes(16).toString('hex')}`)
    const hash = createHash('sha256').update(bytes).digest()
    const failedId = await insertFailedOwner(user.id, hash)
    const failed = (await getImageById(failedId))!
    const [winnerId, firstLoserId, secondLoserId] = await Promise.all([
      insertPendingTestImage(user.id),
      insertPendingTestImage(user.id),
      insertPendingTestImage(user.id),
    ])
    await Promise.all([winnerId, firstLoserId, secondLoserId].map(id => stageSource(id, bytes)))
    const [{ image: firstLoser }, { image: secondLoser }] = await Promise.all([
      claimImageUpload(user.id, firstLoserId),
      claimImageUpload(user.id, secondLoserId),
    ])
    await completeImageUpload(user, winnerId)

    const paused = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const deleteSource = uploadStorage.deleteImageUploadSourceFromS3
    vi.spyOn(uploadStorage, 'deleteImageUploadSourceFromS3').mockImplementation(async image => {
      if (image.id === firstLoserId) {
        paused.resolve()
        await resume.promise
      }
      return deleteSource(image)
    })
    const first = replaceFailedImage(failed, firstLoser, hash)
    void first.catch(() => undefined)
    try {
      await waitForRealGlideEvent(paused.promise, 'first losing upload source deletion')
      await expect(replaceFailedImage(failed, secondLoser, hash)).resolves.toMatchObject({
        id: winnerId,
      })
      await expect(getImageById(secondLoserId)).resolves.toBeNull()
      await expect(s3ObjectExists(S3Buckets.imageUploads, secondLoserId)).resolves.toBe(false)
    } finally {
      resume.resolve()
      await expect(first).resolves.toMatchObject({ id: winnerId })
    }
    await expect(getImageById(firstLoserId)).resolves.toBeNull()
    await expect(s3ObjectExists(S3Buckets.imageUploads, firstLoserId)).resolves.toBe(false)
  })

  it('cleans the losing upload when a stale failed-image lookup finds a now-deleted digest owner', async () => {
    const bytes = Buffer.from(`deleted replacement owner ${randomBytes(16).toString('hex')}`)
    const hash = createHash('sha256').update(bytes).digest()
    const failedId = await insertFailedOwner(user.id, hash)
    const failed = (await getImageById(failedId))!
    const incomingId = await insertPendingTestImage(user.id)
    await stageSource(incomingId, bytes)
    const { image: incoming } = await claimImageUpload(user.id, incomingId)
    await markImageDeleted(failedId)

    await expect(replaceFailedImage(failed, incoming, hash)).rejects.toMatchObject({ status: 400 })
    await expect(getImageById(failedId, true)).resolves.toMatchObject({
      sha_256: hash,
      deleted_at: expect.any(Date),
    })
    await expect(getImageById(incomingId)).resolves.toBeNull()
    await expect(s3ObjectExists(S3Buckets.imageUploads, incomingId)).resolves.toBe(false)
  })

  it('reopens terminal cleanup when deleting a late-promoted object fails after deletion acknowledged storage', async () => {
    const bytes = Buffer.from(`late promotion retry ${randomBytes(16).toString('hex')}`)
    const { image_id: imageId } = await createImageUploadUrl(user, {
      contentType: 'image/jpeg',
      contentLength: 1024,
    })
    await stageSource(imageId, bytes)
    let promotedKey = ''
    let failNextDelete = false
    const persistHash = digestModule.persistImageHashWhileProcessing
    vi.spyOn(digestModule, 'persistImageHashWhileProcessing').mockImplementation(
      async (hash, id) => {
        const claimed = await persistHash(hash, id)
        if (id === imageId) {
          promotedKey = claimed.s3_key
          await deleteImageById(imageId)
          // Arm failure only after deleteImageById finishes, so only the rejected-promotion delete fails.
          failNextDelete = true
        }
        return claimed
      },
    )
    const middlewareName = `fail-first-image-delete-${imageId}`
    S3ImagesClient.middlewareStack.add(
      (next, context) => async args => {
        const input = args.input as { Bucket?: string; Key?: string }
        if (
          failNextDelete &&
          context.commandName === 'DeleteObjectCommand' &&
          input.Bucket === S3Buckets.images &&
          input.Key === promotedKey
        ) {
          failNextDelete = false
          throw new Error('transient s3 failure')
        }
        return next(args)
      },
      { step: 'initialize', name: middlewareName },
    )
    try {
      await expect(completeImageUpload(user, imageId)).rejects.toMatchObject({ status: 409 })
    } finally {
      S3ImagesClient.middlewareStack.remove(middlewareName)
    }

    expect(await getImageById(imageId, true)).toMatchObject({
      deleted_at: expect.any(Date),
      upload_promoted_at: expect.any(Date),
      upload_source_deleted_at: null,
    })
    await expect(s3ObjectExists(S3Buckets.images, promotedKey)).resolves.toBe(true)

    await expect(cleanupStagedUploadSources([imageId])).resolves.toBe(1)
    await expect(s3ObjectExists(S3Buckets.images, promotedKey)).resolves.toBe(false)
    expect((await getImageById(imageId, true))?.upload_source_deleted_at).toBeInstanceOf(Date)
  })
})
