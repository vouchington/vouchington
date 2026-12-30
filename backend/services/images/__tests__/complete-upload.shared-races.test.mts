import { randomBytes } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { S3Buckets } from '@modules/aws'
import * as imageUploadsEnqueues from '@queues/image-uploads/enqueues'
import { createTestUser } from '@voucha/test-helpers'
import { updateImageStatus } from '@voucha/test-helpers/entities/images'
import { putS3Object, s3ObjectExists } from '@voucha/test-helpers/aws-emulator-s3'
import { createImageUploadUrl } from '../create-upload-url.mts'
import { completeImageUpload } from '../complete-upload.mts'
import { deleteImageById } from '../delete.mts'
import { getImageByIdFromPrimary } from '../get.mts'

async function stageUpload(user: { id: string }, bytes: Buffer): Promise<string> {
  const upload = await createImageUploadUrl(user, {
    contentType: 'image/png',
    contentLength: bytes.length,
  })
  await putS3Object({
    Bucket: S3Buckets.imageUploads,
    Key: upload.image_id,
    Body: bytes,
    ContentType: 'image/png',
  })
  return upload.image_id
}

describe('completeImageUpload shared hash races and refusals', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(imageUploadsEnqueues, 'enqueueExtractImageMetadata').mockResolvedValue(
      undefined as never,
    )
  })

  it('refuses a new upload when another uploader previously deleted the same file hash', async () => {
    const firstUser = await createTestUser()
    const secondUser = await createTestUser()
    const bytes = Buffer.from(`refused-deleted-hash ${randomBytes(16).toString('hex')}`)

    const firstId = await stageUpload(firstUser, bytes)
    await completeImageUpload(firstUser, firstId)
    await updateImageStatus(firstId, 'complete')
    await deleteImageById(firstId)

    const secondId = await stageUpload(secondUser, bytes)
    await expect(completeImageUpload(secondUser, secondId)).rejects.toMatchObject({
      status: 400,
      message: 'Image was previously flagged and deleted',
    })
    expect(await getImageByIdFromPrimary(secondId, true)).toBeNull()
    await expect(s3ObjectExists(S3Buckets.imageUploads, secondId)).resolves.toBe(false)
  })

  it('coalesces two concurrent uploads by the same account for the same file', async () => {
    const user = await createTestUser()
    const bytes = Buffer.from(`same-user-race ${randomBytes(16).toString('hex')}`)

    const firstId = await stageUpload(user, bytes)
    const secondId = await stageUpload(user, bytes)

    const [first, second] = await Promise.all([
      completeImageUpload(user, firstId),
      completeImageUpload(user, secondId),
    ])

    expect(second.id).toBe(first.id)
    expect(second.s3_key).toBe(first.s3_key)
    const surviving = [
      await getImageByIdFromPrimary(firstId, true),
      await getImageByIdFromPrimary(secondId, true),
    ].filter(Boolean)
    expect(surviving).toHaveLength(1)
    await expect(s3ObjectExists(S3Buckets.imageUploads, firstId)).resolves.toBe(false)
    await expect(s3ObjectExists(S3Buckets.imageUploads, secondId)).resolves.toBe(false)
  })
})
