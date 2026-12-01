import { beginTransaction, write } from '@data-stores/psql'
import { isUniqueViolation } from '@vouchington/postgres'
import onError from '@modules/on-error'
import createHttpError from 'http-errors'
import { getImageByHash, getImageById } from './get.mts'
import {
  deleteImageFinalObjectFromS3,
  deleteImageUploadSourceFromS3,
} from './s3-upload-lifecycle.mts'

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
  const { rows } = await write<ImageCompletionRecord>(
    `/* persistHashWhileProcessing */
    UPDATE images
    SET sha_256 = $1
    WHERE id = $2
      AND deleted_at IS NULL
      AND upload_started_at IS NOT NULL
      AND upload_completed_at IS NULL
      AND upload_failed_at IS NULL
    RETURNING id, s3_key, sha_256, upload_started_at, upload_promoted_at, upload_completed_at, upload_failed_at
  `,
    [hash, imageId],
  )
  const image = rows[0]
  if (!image) throw createHttpError(409, 'Image upload is no longer in a processing state')
  return image
}

export async function replaceFailedImage(
  existing: ImageUploadSourceRecord,
  incoming: ImageUploadSourceRecord,
  hash: Buffer,
): Promise<ImageCompletionRecord> {
  // Delete the failed row's private per-ID objects while its coordinates exist. Because every
  // upload uses its own UUID key in S3, deleting `existing.id` cannot collide with `incoming.id`
  // or any other upload sharing `hash`. If deletion fails, retain the row for retry.
  await deleteImageUploadSourceFromS3(existing)
  await deleteImageFinalObjectFromS3(existing.id)

  try {
    return await replaceFailedImageInTransaction(existing.id, incoming.id, hash)
  } catch (err) {
    if (!isUniqueViolation(err)) throw err
    const winner = await getImageByHash(hash, true)
    if (!winner) throw err

    // Only the incoming upload owns this private staging key and row.
    await deleteImageUploadSourceFromS3(incoming)
    await deletePendingImage(incoming.id).catch(onError)
    if (winner.deleted_at) {
      throw createHttpError(400, 'Image was previously flagged and deleted')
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
    SET sha_256 = $1
    WHERE id = $2
      AND deleted_at IS NULL
      AND upload_started_at IS NOT NULL
      AND upload_completed_at IS NULL
      AND upload_failed_at IS NULL
    RETURNING id, s3_key, sha_256, upload_started_at, upload_promoted_at, upload_completed_at, upload_failed_at
  `,
    [hash, incomingId],
  )
  const image = rows[0]
  if (!image) throw createHttpError(409, 'Image upload is no longer in a processing state')
  await transaction.commit()
  return image
}
