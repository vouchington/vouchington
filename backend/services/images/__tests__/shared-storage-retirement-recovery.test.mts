import { createHash, randomBytes } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { S3Buckets } from '@modules/aws'
import * as imageUploadsEnqueues from '@queues/image-uploads/enqueues'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  getRetiredStorageWindowForIds,
  imageStorageObjectExists,
  insertTestImageStorageObject,
} from '@voucha/test-helpers/entities/image-storage-fixtures'
import { putS3Object, s3ObjectExists } from '@voucha/test-helpers/aws-emulator-s3'
import { createImageUploadUrl } from '../create-upload-url.mts'
import { completeImageUpload } from '../complete-upload.mts'
import { cleanupAbandonedUploads } from '../cleanup-abandoned-uploads.mts'
import { cleanupStagedUploadSources } from '../cleanup-staged-upload-source.mts'
import { initializeAbandonedUploadSweep } from '../cleanup-upload-sweep.mts'
import { deleteImageById } from '../delete.mts'
import { getImageById } from '../get.mts'
import * as storageObjects from '../storage-objects.mts'
import { markImageUploadFailed } from '../upload-state.mts'
import { imagesWorkConfig } from '../work-limits.mts'

async function stageSource(imageId: string, bytes: Buffer): Promise<void> {
  await putS3Object({
    Bucket: S3Buckets.imageUploads,
    Key: imageId,
    Body: bytes,
    ContentType: 'image/png',
  })
}

async function completeTestUpload(user: { id: string }, bytes: Buffer) {
  const upload = await createImageUploadUrl(user, {
    contentType: 'image/png',
    contentLength: bytes.length,
  })
  await stageSource(upload.image_id, bytes)
  return completeImageUpload(user, upload.image_id)
}

describe('shared image storage retirement recovery', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(imageUploadsEnqueues, 'enqueueExtractImageMetadata').mockResolvedValue(
      undefined as never,
    )
  })

  it('retries retiring a deleted completed image after retire fails once', async () => {
    const user = await createTestUser()
    const bytes = Buffer.from(`retire-retry-delete ${randomBytes(16).toString('hex')}`)
    const completed = await completeTestUpload(user, bytes)
    expect((await getImageById(completed.id))?.upload_source_deleted_at).toBeInstanceOf(Date)

    vi.spyOn(storageObjects, 'retireImageStorageObjectIfUnused').mockRejectedValueOnce(
      new Error('transient db failure'),
    )
    await deleteImageById(completed.id)

    // Still unacknowledged because retire failed; object remains in S3.
    expect((await getImageById(completed.id, true))?.upload_source_deleted_at).toBeNull()
    await expect(s3ObjectExists(S3Buckets.images, completed.s3_key)).resolves.toBe(true)

    // Staged cleanup sweep retries retirement and removes the object + storage row.
    expect(await cleanupStagedUploadSources([completed.id])).toBe(1)
    expect((await getImageById(completed.id, true))?.upload_source_deleted_at).toBeInstanceOf(Date)
    await expect(s3ObjectExists(S3Buckets.images, completed.s3_key)).resolves.toBe(false)
    await expect(imageStorageObjectExists({ s3Key: completed.s3_key })).resolves.toBe(false)
  })

  it('clears upload_source_deleted_at on failed metadata extraction so the sweep retires the object', async () => {
    const user = await createTestUser()
    const bytes = Buffer.from(`retire-retry-meta-fail ${randomBytes(16).toString('hex')}`)
    const completed = await completeTestUpload(user, bytes)
    expect((await getImageById(completed.id))?.upload_source_deleted_at).toBeInstanceOf(Date)

    await markImageUploadFailed(completed.id, 'unsupported format')
    const failed = await getImageById(completed.id)
    expect(failed?.upload_failed_at).toBeInstanceOf(Date)
    expect(failed?.upload_source_deleted_at).toBeNull()

    expect(await cleanupStagedUploadSources([completed.id])).toBe(1)
    await expect(s3ObjectExists(S3Buckets.images, completed.s3_key)).resolves.toBe(false)
    expect((await getImageById(completed.id))?.upload_source_deleted_at).toBeInstanceOf(Date)
  })

  it('acknowledges a deleted image once without deleting the object while another live image uses it', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const bytes = Buffer.from(`still-in-use ${randomBytes(16).toString('hex')}`)
    const sha256 = createHash('sha256').update(bytes).digest()
    const first = await completeTestUpload(firstUser, bytes)
    const second = await completeTestUpload(secondUser, bytes)
    expect(second.s3_key).toBe(first.s3_key)
    expect(second.sha_256).toEqual(sha256)

    await deleteImageById(first.id)
    expect((await getImageById(first.id, true))?.upload_source_deleted_at).toBeInstanceOf(Date)
    expect(await cleanupStagedUploadSources([first.id])).toBe(0)
    await expect(s3ObjectExists(S3Buckets.images, first.s3_key)).resolves.toBe(true)
    expect(await getImageById(second.id)).not.toBeNull()
  })

  it('continues the retiredStorage sweep past its first page until all retired objects are removed', async context => {
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(imagesWorkConfig, { cleanup_batch_size: 1 }),
    )
    const rows = []
    for (let i = 0; i < 3; i++) {
      const row = await insertTestImageStorageObject(randomBytes(32), { retired: true })
      await putS3Object({ Bucket: S3Buckets.images, Key: row.s3_key, Body: `retired-${i}` })
      rows.push(row)
    }

    let sweep = await initializeAbandonedUploadSweep()
    sweep.windows.staged.done = true
    sweep.windows.recovery.done = true
    sweep.windows.abandonment.done = true
    sweep.windows.retiredStorage = await getRetiredStorageWindowForIds(rows.map(row => row.id))
    const saveSweep = async (next: typeof sweep) => {
      sweep = next
    }

    const first = await cleanupAbandonedUploads(sweep, saveSweep)
    expect(first.hasMore).toBe(true)
    expect(sweep.windows.retiredStorage.after).toBeDefined()

    let iterations = 1
    while (!sweep.windows.retiredStorage.done && iterations < 20) {
      await cleanupAbandonedUploads(sweep, saveSweep)
      iterations++
    }
    expect(sweep.windows.retiredStorage.done).toBe(true)
    for (const row of rows) {
      await expect(s3ObjectExists(S3Buckets.images, row.s3_key)).resolves.toBe(false)
      await expect(imageStorageObjectExists({ id: row.id })).resolves.toBe(false)
    }
  })
})
