import { beginTransaction, write } from '@data-stores/psql'
import { isUniqueViolation } from '@vouchington/postgres'
import onError from '@modules/on-error'
import createHttpError from 'http-errors'
import { getImageById, getImageByUploaderAndHash, hasFlaggedOrDeletedImageByHash } from './get.mts'
import { deleteImageUploadSourceFromS3 } from './s3-upload-lifecycle.mts'
import { attachActiveImageStorageObject } from './storage-objects.mts'

type ImageRow = NonNullable<Awaited<ReturnType<typeof getImageById>>>
type ImageUploadSourceRecord = Parameters<typeof deleteImageUploadSourceFromS3>[0]
type ImageCompletionRecord = Pick<
  ImageRow,
  | 'id'
  | 's3_key'
  | 'sha_256'
  | 'upload_started_at'
  | 'upload_promoted_at'
  | 'upload_completed_at'
  | 'upload_failed_at'
>

export class FlaggedImageUploadError extends Error {
  readonly status = 400
  readonly statusCode = 400
  readonly expose = true

  constructor() {
    super('Image was previously flagged and deleted')
    this.name = 'FlaggedImageUploadError'
  }
}

export async function deletePendingImage(imageId: string): Promise<void> {
  await write(
    `/* deletePendingImage */
    DELETE FROM images WHERE id = $1
  `,
    [imageId],
  )
}

export async function persistImageHashWhileProcessing(
  hash: Buffer,
  imageId: string,
): Promise<ImageCompletionRecord> {
  await using transaction = await beginTransaction()
  const storageObject = await attachActiveImageStorageObject(transaction, hash)
  if (await hasFlaggedOrDeletedImageByHash(hash, transaction)) {
    throw new FlaggedImageUploadError()
  }
  const { rows } = await transaction<ImageCompletionRecord>(
    `/* persistHashWhileProcessing */
    UPDATE images
    SET sha_256 = $1,
        s3_key = $2
    WHERE id = $3
      AND deleted_at IS NULL
      AND upload_started_at IS NOT NULL
      AND upload_completed_at IS NULL
      AND upload_failed_at IS NULL
    RETURNING id, s3_key, sha_256, upload_started_at, upload_promoted_at, upload_completed_at, upload_failed_at
  `,
    [hash, storageObject.s3_key, imageId],
  )
  const image = rows[0]
  if (!image) throw createHttpError(409, 'Image upload is no longer in a processing state')
  await transaction.commit()
  return image
}

export async function replaceFailedImage(
  existing: ImageUploadSourceRecord & { created_by_id: string },
  incoming: ImageUploadSourceRecord,
  hash: Buffer,
): Promise<ImageCompletionRecord> {
  // Delete only the failed row's private per-ID staging object. Never delete from S3Buckets.images
  // here: incoming is attaching to the same hash and other uploaders may share the object.
  await deleteImageUploadSourceFromS3(existing)

  try {
    return await replaceFailedImageInTransaction(existing.id, incoming.id, hash)
  } catch (err) {
    if (err instanceof FlaggedImageUploadError) {
      await deleteImageUploadSourceFromS3(incoming)
      await deletePendingImage(incoming.id).catch(onError)
      throw err
    }
    if (!isUniqueViolation(err)) throw err
    const winner = await getImageByUploaderAndHash(existing.created_by_id, hash, true)
    if (!winner) throw err

    // Only the incoming upload owns this private staging key and row.
    await deleteImageUploadSourceFromS3(incoming)
    await deletePendingImage(incoming.id).catch(onError)
    if (winner.deleted_at) {
      throw new FlaggedImageUploadError()
    }
    return winner
  }
}

async function replaceFailedImageInTransaction(
  existingId: string,
  incomingId: string,
  hash: Buffer,
): Promise<ImageCompletionRecord> {
  await using transaction = await beginTransaction()
  const storageObject = await attachActiveImageStorageObject(transaction, hash)
  if (await hasFlaggedOrDeletedImageByHash(hash, transaction)) {
    throw new FlaggedImageUploadError()
  }
  await transaction(
    `/* replaceFailedImage:delete */
    DELETE FROM images
    WHERE id = $1
      AND deleted_at IS NULL
      AND upload_failed_at IS NOT NULL
    `,
    [existingId],
  )
  const { rows } = await transaction<ImageCompletionRecord>(
    `/* replaceFailedImage:persist */
    UPDATE images
    SET sha_256 = $1,
        s3_key = $2
    WHERE id = $3
      AND deleted_at IS NULL
      AND upload_started_at IS NOT NULL
      AND upload_completed_at IS NULL
      AND upload_failed_at IS NULL
    RETURNING id, s3_key, sha_256, upload_started_at, upload_promoted_at, upload_completed_at, upload_failed_at
  `,
    [hash, storageObject.s3_key, incomingId],
  )
  const image = rows[0]
  if (!image) throw createHttpError(409, 'Image upload is no longer in a processing state')
  await transaction.commit()
  return image
}
