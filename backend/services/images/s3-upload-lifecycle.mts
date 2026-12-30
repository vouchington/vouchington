import fs from 'node:fs/promises'
import { timingSafeEqual } from 'node:crypto'
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { S3Buckets, S3ImageUploadsClient, S3ImagesClient } from '@modules/aws'
import type { MediaBody } from '@vouchington/media'
import { freezeImageUpload } from './freeze-upload.mts'

export interface ImageUploadSourceRecord {
  id: string
  s3_key: string
  upload_staged_at: Date | null
}

interface FrozenImageFile {
  contentType?: string
  filename: string
  sha256: Buffer
}

/* no-mistakes: integration=aws */
export async function getImageUploadSourceFromS3(image: ImageUploadSourceRecord) {
  return S3ImageUploadsClient.send(
    new GetObjectCommand({
      Bucket: S3Buckets.imageUploads,
      Key: image.id,
    }),
  )
}

/**
 * Promote verified frozen bytes to the storage object's immutable, never-reused key
 * (`<sha256 hex>-<image_storage_objects.id>`). The object is conditionally created and
 * never overwritten; on 412 the existing object is verified against `image.sha256`.
 */
/* no-mistakes: integration=aws */
export async function promoteFrozenImageToS3(
  s3Key: string,
  image: FrozenImageFile,
): Promise<{ created: boolean; s3Key: string }> {
  const created = await putFrozenImageToS3AtKey(s3Key, image)
  return { created, s3Key }
}

async function putFrozenImageToS3AtKey(key: string, image: FrozenImageFile): Promise<boolean> {
  try {
    await using fd = await fs.open(image.filename, 'r')
    await S3ImagesClient.send(
      new PutObjectCommand({
        Bucket: S3Buckets.images,
        Key: key,
        Body: fd.createReadStream(),
        IfNoneMatch: '*',
        ...(image.contentType ? { ContentType: image.contentType } : {}),
      }),
    )
    return true
  } catch (err) {
    if (!isPreconditionFailed(err)) throw err
  }

  const existing = await S3ImagesClient.send(
    new GetObjectCommand({ Bucket: S3Buckets.images, Key: key }),
  )
  if (!existing.Body) throw new Error(`Final image ${key} has no readable body`)
  const frozen = await freezeImageUpload(existing.Body as unknown as MediaBody)
  try {
    if (!timingSafeEqual(frozen.sha256, image.sha256)) {
      throw new Error(`Final image integrity mismatch at key ${key}`)
    }
  } finally {
    await frozen.cleanup()
  }
  return false
}

/* no-mistakes: integration=aws */
export async function deleteImageUploadSourceFromS3(image: ImageUploadSourceRecord): Promise<void> {
  await S3ImageUploadsClient.send(
    new DeleteObjectCommand({
      Bucket: S3Buckets.imageUploads,
      Key: image.id,
    }),
  )
}

/** Internal helper for retired storage object cleanup; callers must go through storage-objects.mts. */
/* no-mistakes: integration=aws */
export async function deleteImageObjectFromS3(s3Key: string): Promise<void> {
  await S3ImagesClient.send(
    new DeleteObjectCommand({
      Bucket: S3Buckets.images,
      Key: s3Key,
    }),
  )
}

function isPreconditionFailed(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const metadata = '$metadata' in error ? error.$metadata : undefined
  return (
    (typeof metadata === 'object' &&
      metadata !== null &&
      'httpStatusCode' in metadata &&
      metadata.httpStatusCode === 412) ||
    ('name' in error && error.name === 'PreconditionFailed')
  )
}
