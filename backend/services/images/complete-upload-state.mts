import {
  beginTransaction,
  write,
  type QueryExecutor,
  type TransactionQuery,
} from '@data-stores/psql'
import createHttpError from 'http-errors'
import { deriveUploadStatus } from './get-upload-state.mts'
import { getImageById } from './get.mts'
import { imagesWorkMaxValues } from './work-limits.mts'

type ImageRow = NonNullable<Awaited<ReturnType<typeof getImageById>>>
export type ImageUploadRecord = Pick<
  ImageRow,
  | 'id'
  | 'created_by_id'
  | 'deleted_at'
  | 's3_key'
  | 'sha_256'
  | 'upload_staged_at'
  | 'upload_started_at'
  | 'upload_promoted_at'
  | 'upload_completed_at'
  | 'upload_failed_at'
>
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
export async function claimImageUpload(
  userId: string,
  imageId: string,
  options?: { query?: TransactionQuery },
): Promise<{ claimed: boolean; image: ImageUploadRecord }> {
  await using owned = options?.query ? undefined : await beginTransaction()
  const transaction = options?.query ?? owned!
  await assertActiveUploadUser(transaction, userId)
  const { rows } = await transaction<ImageUploadRecord>(
    `/* claimImageUpload:read */
    SELECT id, created_by_id, deleted_at, s3_key, sha_256, upload_staged_at,
      upload_started_at, upload_promoted_at, upload_completed_at, upload_failed_at
    FROM images
    WHERE id = $1
  `,
    [imageId],
  )
  const image = rows[0]
  if (!image || image.deleted_at) throw createHttpError(404, 'Image not found')
  if (image.created_by_id !== userId) {
    throw createHttpError(403, 'Not authorized to complete this upload')
  }

  const status = deriveUploadStatus(image)
  if (status === 'complete') {
    await owned?.commit()
    return { claimed: false, image }
  }
  if (status === 'processing') throw createHttpError(409, 'Upload is already being processed')
  if (status !== 'pending') {
    throw createHttpError(400, `Cannot complete upload with status: ${status}`)
  }

  const { rows: claimedRows } = await transaction<ImageUploadRecord>(
    `/* claimImageUpload:update */
    UPDATE images
    SET upload_started_at = CURRENT_TIMESTAMP
    WHERE id = $1 AND created_by_id = $2
      AND deleted_at IS NULL
      AND upload_started_at IS NULL
      AND upload_completed_at IS NULL
      AND upload_failed_at IS NULL
      AND EXISTS (SELECT 1 FROM users WHERE users.id = $2 AND users.deleted_at IS NULL)
    RETURNING id, created_by_id, deleted_at, s3_key, sha_256, upload_staged_at,
      upload_started_at, upload_promoted_at, upload_completed_at, upload_failed_at
  `,
    [imageId, userId],
  )
  const claimed = claimedRows[0]
  if (!claimed) throw createHttpError(409, 'Upload is already being processed')
  await owned?.commit()
  return { claimed: true, image: claimed }
}

export async function persistPromotedImageKey(
  imageId: string,
  sha256: Buffer,
  s3Key: string,
  options?: { query?: TransactionQuery },
): Promise<ImageCompletionRecord> {
  await using owned = options?.query ? undefined : await beginTransaction()
  const transaction = options?.query ?? owned!
  const { rows: creatorRows } = await transaction<{ created_by_id: string }>(
    `/* persistPromotedImageKey:creator */ SELECT created_by_id FROM images WHERE id = $1`,
    [imageId],
  )
  const creatorId = creatorRows[0]?.created_by_id
  if (!creatorId) throw createHttpError(409, 'Image upload is no longer eligible for promotion')
  await assertActiveUploadUser(transaction, creatorId)
  const { rows: updatedRows } = await transaction<ImageCompletionRecord>(
    `/* persistPromotedImageKey:update */
    UPDATE images
    SET s3_key = $1,
        upload_promoted_at = CURRENT_TIMESTAMP
    WHERE id = $2 AND created_by_id = $3
      AND deleted_at IS NULL AND upload_started_at IS NOT NULL
      AND upload_completed_at IS NULL AND upload_failed_at IS NULL AND sha_256 = $4
      AND EXISTS (SELECT 1 FROM users WHERE users.id = $3 AND users.deleted_at IS NULL)
    RETURNING id, s3_key, sha_256, upload_started_at, upload_promoted_at, upload_completed_at, upload_failed_at
  `,
    [s3Key, imageId, creatorId, sha256],
  )
  if (!updatedRows[0])
    throw createHttpError(409, 'Image upload is no longer eligible for promotion')
  await owned?.commit()
  return updatedRows[0]!
}

export async function markImageUploadSourceDeleted(
  imageId: string,
  options?: { query?: TransactionQuery },
): Promise<void> {
  await markImageUploadSourcesDeleted([imageId], options)
}

/** Re-open bounded staged cleanup when rejecting a late promotion fails to delete its S3 object. */
export async function reopenTerminalStorageCleanup(imageId: string): Promise<void> {
  await write(
    `/* reopenTerminalStorageCleanup */
    UPDATE images
    SET upload_source_deleted_at = NULL,
        upload_promoted_at = COALESCE(upload_promoted_at, CURRENT_TIMESTAMP)
    WHERE id = $1
      AND (deleted_at IS NOT NULL OR upload_failed_at IS NOT NULL)
  `,
    [imageId],
  )
}

/** Acknowledge only storage deletions that succeeded, in one bounded transaction. */
export async function markImageUploadSourcesDeleted(
  imageIds: readonly string[],
  options?: { query?: TransactionQuery },
): Promise<void> {
  const ids = [...new Set(imageIds)]
  if (ids.length === 0) return
  if (ids.length > imagesWorkMaxValues.cleanup_batch_size)
    throw new Error('Image source deletion acknowledgement exceeds its bounded page')
  await using owned = options?.query ? undefined : await beginTransaction()
  const transaction = options?.query ?? owned!
  await acknowledgeImageUploadSources(transaction, ids)
  await owned?.commit()
}

async function acknowledgeImageUploadSources(query: QueryExecutor, ids: string[]): Promise<void> {
  // The conditional UPDATE is idempotent for one ID and preserves the first acknowledgement.
  // lock-reason: prevents: overlapping acknowledgement batches acquiring image rows in opposite order; writer: abandoned upload cleanup and source acknowledgement.
  if (ids.length > 1) {
    await query(
      `/* markImageUploadSourcesDeleted:lock */
      SELECT id
      FROM images
      WHERE id = ANY($1::uuid[]) AND upload_source_deleted_at IS NULL
      ORDER BY id LIMIT $2 FOR UPDATE
    `,
      [ids, ids.length],
    )
  }
  await query(
    `/* markImageUploadSourcesDeleted:update */
    UPDATE images
    SET upload_source_deleted_at = CURRENT_TIMESTAMP,
        sha_256 = CASE
          WHEN deleted_at IS NOT NULL
            AND upload_completed_at IS NULL
          THEN NULL
          ELSE sha_256
        END
    WHERE id = ANY($1::uuid[])
      AND upload_source_deleted_at IS NULL
  `,
    [ids],
  )
}

async function assertActiveUploadUser(query: QueryExecutor, userId: string): Promise<void> {
  const { rows } = await query(
    '/* assertActiveUploadUser */ SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
    [userId],
  )
  if (!rows[0]) throw createHttpError(401, 'User not found')
}
