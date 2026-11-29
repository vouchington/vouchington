import { beginTransaction, write } from '@data-stores/psql'
import { isUniqueViolation } from '@vouchington/postgres'
import onError from '@modules/on-error'
import createHttpError from 'http-errors'
import { getImageByHash, getImageById } from './get.mts'
import {
  deleteImageDeliveryAliasFromS3,
  deleteImageUploadSourceFromS3,
} from './s3-upload-lifecycle.mts'
import { withImageStorageLifecycleLock } from './storage-lifecycle-lock.mts'

type ImageRow = NonNullable<Awaited<ReturnType<typeof getImageById>>>
type ImageUploadSourceRecord = Parameters<typeof deleteImageUploadSourceFromS3>[0]
type ImageCompletionRecord = Pick<
  ImageRow,
  'id' | 's3_key' | 'sha_256' | 'upload_started_at' | 'upload_completed_at' | 'upload_failed_at'
>
type FailedImageReplacement = { replacement: ImageCompletionRecord } | { winner: ImageRow }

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
    RETURNING id, s3_key, sha_256, upload_started_at, upload_completed_at, upload_failed_at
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
  const result = await withImageStorageLifecycleLock(existing.id, () =>
    replaceFailedImageWhileLocked(existing, incoming, hash),
  )
  if ('replacement' in result) return result.replacement

  // Only the incoming upload owns this private staging key and row.
  await deleteImageUploadSourceFromS3(incoming)
  await deletePendingImage(incoming.id).catch(onError)
  if (result.winner.deleted_at) {
    throw createHttpError(400, 'Image was previously flagged and deleted')
  }
  return result.winner
}

async function replaceFailedImageWhileLocked(
  existing: ImageUploadSourceRecord,
  incoming: ImageUploadSourceRecord,
  hash: Buffer,
): Promise<FailedImageReplacement> {
  // Delete the failed row's source while its storage coordinates still exist. If deletion fails,
  // retain the row so a later retry can find and clean the object instead of orphaning it.
  await deleteImageUploadSourceFromS3(existing)
  await deleteImageDeliveryAliasFromS3(existing.id)

  try {
    const replaceFailedImageInTransaction = async (): Promise<ImageCompletionRecord> => {
      await using transaction = await beginTransaction()
      const replaceFailedImageRows = async (query: typeof transaction) => {
        await query(
          `/* replaceFailedImage:delete */
        DELETE FROM images
        WHERE id = $1
          AND deleted_at IS NULL
          AND upload_failed_at IS NOT NULL
        `,
          [existing.id],
        )
        const { rows } = await query<ImageCompletionRecord>(
          `/* replaceFailedImage:persist */
        UPDATE images
        SET sha_256 = $1
        WHERE id = $2
          AND deleted_at IS NULL
          AND upload_started_at IS NOT NULL
          AND upload_completed_at IS NULL
          AND upload_failed_at IS NULL
        RETURNING id, s3_key, sha_256, upload_started_at, upload_completed_at, upload_failed_at
      `,
          [hash, incoming.id],
        )
        const image = rows[0]
        if (!image) throw createHttpError(409, 'Image upload is no longer in a processing state')
        return image
      }
      const result = await replaceFailedImageRows(transaction)
      await transaction.commit()
      return result
    }
    return { replacement: await replaceFailedImageInTransaction() }
  } catch (err) {
    if (!isUniqueViolation(err)) throw err
    const winner = await getImageByHash(hash, true)
    if (!winner) throw err
    return { winner }
  }
}
