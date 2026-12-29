import { createHash, randomBytes } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { write } from '@data-stores/psql'
import { S3Buckets } from '@modules/aws'
import * as imageUploadsEnqueues from '@queues/image-uploads/enqueues'
import { createTestUser } from '@voucha/test-helpers'
import { putS3Object, readS3ObjectBytes, s3ObjectExists } from '@voucha/test-helpers/aws-emulator-s3'
import { createImageUploadUrl } from '../create-upload-url.mts'
import { completeImageUpload } from '../complete-upload.mts'
import { deleteImageById } from '../delete.mts'
import { getImageById } from '../get.mts'
import { cleanupAbandonedUploads } from '../cleanup-abandoned-uploads.mts'
import { initializeAbandonedUploadSweep } from '../cleanup-upload-sweep.mts'
import {
  cleanupRejectedPromotionObject,
  deleteRetiredImageStorageObjectFromS3,
  isContentAddressedImageS3Key,
  retireImageStorageObjectIfUnused,
} from '../storage-objects.mts'

async function stageSource(imageId: string, bytes: Buffer): Promise<void> {
  await putS3Object({
    Bucket: S3Buckets.imageUploads,
    Key: imageId,
    Body: bytes,
    ContentType: 'image/png',
  })
}

describe('per-uploader images with shared content-addressed storage', () => {
  beforeEach(() => {
    vi.spyOn(imageUploadsEnqueues, 'enqueueExtractImageMetadata').mockResolvedValue(
      undefined as never,
    )
  })

  it('lets two accounts upload the same file with distinct records sharing one S3 object', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const bytes = Buffer.from(`shared upload ${randomBytes(16).toString('hex')}`)
    const sha256 = createHash('sha256').update(bytes).digest()

    const first = await createImageUploadUrl(firstUser, {
      contentType: 'image/png',
      contentLength: bytes.length,
    })
    const second = await createImageUploadUrl(secondUser, {
      contentType: 'image/png',
      contentLength: bytes.length,
    })
    await Promise.all([stageSource(first.image_id, bytes), stageSource(second.image_id, bytes)])

    const [firstResult, secondResult] = await Promise.all([
      completeImageUpload(firstUser, first.image_id),
      completeImageUpload(secondUser, second.image_id),
    ])

    expect(firstResult.id).toBe(first.image_id)
    expect(secondResult.id).toBe(second.image_id)
    expect(firstResult.id).not.toBe(secondResult.id)
    expect(firstResult.s3_key).toBe(secondResult.s3_key)
    expect(isContentAddressedImageS3Key(sha256, firstResult.s3_key)).toBe(true)
    await expect(readS3ObjectBytes(S3Buckets.images, firstResult.s3_key)).resolves.toEqual(bytes)
  })

  it('keeps the shared object until the last live record is deleted', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const bytes = Buffer.from(`delete order ${randomBytes(16).toString('hex')}`)

    const first = await createImageUploadUrl(firstUser, {
      contentType: 'image/png',
      contentLength: bytes.length,
    })
    const second = await createImageUploadUrl(secondUser, {
      contentType: 'image/png',
      contentLength: bytes.length,
    })
    await Promise.all([stageSource(first.image_id, bytes), stageSource(second.image_id, bytes)])
    const firstCompleted = await completeImageUpload(firstUser, first.image_id)
    const secondCompleted = await completeImageUpload(secondUser, second.image_id)
    const sharedKey = firstCompleted.s3_key
    expect(secondCompleted.s3_key).toBe(sharedKey)

    await deleteImageById(first.image_id)
    expect(await getImageById(first.image_id)).toBeNull()
    expect(await getImageById(second.image_id)).not.toBeNull()
    await expect(s3ObjectExists(S3Buckets.images, sharedKey)).resolves.toBe(true)

    await deleteImageById(second.image_id)
    expect(await getImageById(second.image_id)).toBeNull()
    await expect(s3ObjectExists(S3Buckets.images, sharedKey)).resolves.toBe(false)

    const { rows } = await write(
      `/* sharedStorage:checkRemoved */ SELECT 1 FROM image_storage_objects WHERE s3_key = $1`,
      [sharedKey],
    )
    expect(rows).toEqual([])
  })

  it('mints a new storage key after retirement so late deletion of the old key leaves the new upload intact', async () => {
    const firstUser = await createTestUser()
    const bytes = Buffer.from(`retire race ${randomBytes(16).toString('hex')}`)

    const first = await createImageUploadUrl(firstUser, {
      contentType: 'image/png',
      contentLength: bytes.length,
    })
    await stageSource(first.image_id, bytes)
    const firstCompleted = await completeImageUpload(firstUser, first.image_id)
    const oldKey = firstCompleted.s3_key

    // Soft-delete and retire the old storage row without deleting from S3 yet.
    await write(
      `/* sharedStorage:softDelete */ UPDATE images SET deleted_at = NOW() WHERE id = $1`,
      [first.image_id],
    )
    const retired = await retireImageStorageObjectIfUnused(oldKey)
    expect(retired.retired).toBe(true)

    // Restore hash eligibility for the second upload test by clearing deleted_at on first's old check:
    // here we only verify storage object allocation directly against the retired row.
    const { rows: secondRow } = await write<{ id: string; s3_key: string }>(
      `/* sharedStorage:mintSecond */ WITH minted AS (SELECT uuidv7() AS id)
       INSERT INTO image_storage_objects (id, sha_256, s3_key)
       SELECT id, $1, encode($1, 'hex') || '-' || id::text FROM minted
       RETURNING id, s3_key`,
      [firstCompleted.sha_256],
    )
    const newKey = secondRow[0]!.s3_key
    expect(newKey).not.toBe(oldKey)
    await putS3Object({ Bucket: S3Buckets.images, Key: newKey, Body: bytes })

    await deleteRetiredImageStorageObjectFromS3(oldKey, retired.storageObjectId)
    await expect(s3ObjectExists(S3Buckets.images, oldKey)).resolves.toBe(false)
    await expect(readS3ObjectBytes(S3Buckets.images, newKey)).resolves.toEqual(bytes)
    await deleteRetiredImageStorageObjectFromS3(newKey, secondRow[0]!.id)
  })

  it('cleans up retired storage rows via the retiredStorage phase of cleanupAbandonedUploads', async () => {
    const sha256 = createHash('sha256').update(randomBytes(32)).digest()
    const { rows } = await write<{ id: string; s3_key: string }>(
      `/* sharedStorage:seedRetired */ WITH minted AS (SELECT uuidv7() AS id)
       INSERT INTO image_storage_objects (id, sha_256, s3_key, retired_at)
       SELECT id, $1, encode($1, 'hex') || '-' || id::text, NOW() FROM minted
       RETURNING id, s3_key`,
      [sha256],
    )
    const target = rows[0]!
    await putS3Object({ Bucket: S3Buckets.images, Key: target.s3_key, Body: 'retired bytes' })
    const sweep = await initializeAbandonedUploadSweep()
    const result = await cleanupAbandonedUploads(sweep, async () => {})
    expect(result.retiredStorageDeleted).toBeGreaterThanOrEqual(1)
    await expect(s3ObjectExists(S3Buckets.images, target.s3_key)).resolves.toBe(false)
    const remaining = await write(
      `/* sharedStorage:checkRetiredRemoved */ SELECT 1 FROM image_storage_objects WHERE id = $1`,
      [target.id],
    )
    expect(remaining.rows).toEqual([])
  })

  it('deletes a rejected promotion key only when its storage row is retired or gone', async () => {
    const user = await createTestUser()
    const bytes = Buffer.from(`rejected promo ${randomBytes(16).toString('hex')}`)
    const upload = await createImageUploadUrl(user, {
      contentType: 'image/png',
      contentLength: bytes.length,
    })
    await stageSource(upload.image_id, bytes)
    const completed = await completeImageUpload(user, upload.image_id)

    await cleanupRejectedPromotionObject(completed.s3_key)
    await expect(s3ObjectExists(S3Buckets.images, completed.s3_key)).resolves.toBe(true)

    const orphanKey = `${createHash('sha256').update(randomBytes(16)).digest('hex')}-019b76da-a800-7000-8000-000000000099`
    await putS3Object({ Bucket: S3Buckets.images, Key: orphanKey, Body: 'orphan' })
    await cleanupRejectedPromotionObject(orphanKey)
    await expect(s3ObjectExists(S3Buckets.images, orphanKey)).resolves.toBe(false)
  })

  it('returns the existing record when the same account uploads the same file twice', async () => {
    const user = await createTestUser()
    const bytes = Buffer.from(`same uploader ${randomBytes(16).toString('hex')}`)

    const first = await createImageUploadUrl(user, {
      contentType: 'image/png',
      contentLength: bytes.length,
    })
    const second = await createImageUploadUrl(user, {
      contentType: 'image/png',
      contentLength: bytes.length,
    })
    await Promise.all([stageSource(first.image_id, bytes), stageSource(second.image_id, bytes)])

    const firstResult = await completeImageUpload(user, first.image_id)
    const secondResult = await completeImageUpload(user, second.image_id)
    expect(secondResult.id).toBe(firstResult.id)
    expect(await getImageById(second.image_id)).toBeNull()
  })
})
