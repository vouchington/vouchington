import { write } from '@data-stores/psql'
import onError from '@modules/on-error'
import { deleteImageUploadSourceFromS3 } from './s3-upload-lifecycle.mts'
import {
  deleteRetiredImageStorageObjectFromS3,
  retireImageStorageObjectIfUnused,
} from './storage-objects.mts'

const STAGED_SOURCE_CLEANUP_CONCURRENCY = 4

interface RecoverableStagedSource {
  id: string
  row_version: string
  s3_key: string
  sha_256: Buffer | null
  upload_staged_at: Date | null
  upload_promoted_at: Date | null
  upload_completed_at: Date | null
  upload_failed_at: Date | null
  deleted_at: Date | null
}

/**
 * Remove private per-image staged objects and, for terminal rows, retire and delete
 * shared content-addressed storage objects only when no live, processing, or
 * quarantine-pending image row still uses them.
 */
export async function cleanupStagedUploadSources(imageIds: readonly string[]): Promise<number> {
  if (!imageIds.length) return 0
  const { rows } = await write<RecoverableStagedSource>(
    `/* cleanupStagedUploadSource:read */
    SELECT id, xmin::text AS row_version, s3_key, sha_256, upload_staged_at, upload_promoted_at,
      upload_completed_at, upload_failed_at, deleted_at
    FROM images
    WHERE id = ANY($1::uuid[])
      AND upload_staged_at IS NOT NULL
      AND upload_source_deleted_at IS NULL
      AND (deleted_at IS NULL OR deletion_posts_completed_at IS NOT NULL)
      AND (quarantine_pending_at IS NULL OR quarantined_at IS NOT NULL)
    LIMIT $2
  `,
    [imageIds, imageIds.length],
  )
  const successful: RecoverableStagedSource[] = []
  for (let offset = 0; offset < rows.length; offset += STAGED_SOURCE_CLEANUP_CONCURRENCY) {
    const chunk = rows.slice(offset, offset + STAGED_SOURCE_CLEANUP_CONCURRENCY)
    // oxlint-disable-next-line no-await-in-loop -- cap concurrent S3 deletions per sweep
    const deleted = await Promise.all(chunk.map(deleteStagedSource))
    for (const image of deleted) {
      if (image) successful.push(image)
    }
  }
  if (!successful.length) return 0
  // A late promotion can reopen cleanup without changing terminal status. Only
  // acknowledge the row version whose storage keys we actually deleted.
  const result = await write(
    `/* cleanupStagedUploadSource:mark */
      UPDATE images
      SET upload_source_deleted_at = CURRENT_TIMESTAMP,
          sha_256 = CASE
            WHEN deleted_at IS NOT NULL
              AND upload_completed_at IS NULL
            THEN NULL
            ELSE sha_256
          END
      FROM unnest($1::uuid[], $2::text[]) AS cleaned(image_id, row_version)
      WHERE images.id = cleaned.image_id
        AND images.xmin::text = cleaned.row_version
        AND images.upload_source_deleted_at IS NULL
    `,
    [successful.map(image => image.id), successful.map(image => image.row_version)],
  )
  return result.rowCount ?? 0
}

async function deleteStagedSource(image: RecoverableStagedSource) {
  const terminal = image.deleted_at !== null || image.upload_failed_at !== null
  try {
    await deleteImageUploadSourceFromS3(image)
    if (
      terminal &&
      (image.s3_key !== image.id || image.sha_256 !== null || image.upload_promoted_at !== null)
    ) {
      const retired = await retireImageStorageObjectIfUnused(image.s3_key)
      if (retired.retired) {
        // Once retired_at commits, the retiredStorage sweep durably owns the S3 delete.
        try {
          await deleteRetiredImageStorageObjectFromS3(retired.s3Key, retired.storageObjectId)
        } catch (err) {
          onError(err as Error)
        }
      } else if (image.upload_promoted_at !== null && !retired.storageObjectId) {
        // A late rejected promotion may land after its storage row was already removed.
        // Let errors propagate to leave the row unacknowledged for the next sweep.
        await deleteRetiredImageStorageObjectFromS3(image.s3_key, null)
      }
    }
  } catch (err) {
    onError(err as Error)
    return undefined
  }
  return image
}
