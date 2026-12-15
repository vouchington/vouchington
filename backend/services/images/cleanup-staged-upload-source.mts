import { write } from '@data-stores/psql'
import onError from '@modules/on-error'
import {
  deleteImageUploadSourceFromS3,
  deleteKnownImageStorageFromS3,
} from './s3-upload-lifecycle.mts'

interface RecoverableStagedSource {
  id: string
  s3_key: string
  sha_256: Buffer | null
  upload_staged_at: Date | null
  upload_promoted_at: Date | null
  upload_completed_at: Date | null
  upload_failed_at: Date | null
  deleted_at: Date | null
}

/**
 * Remove staged (and for terminal rows, final) per-image S3 objects, then conditionally
 * acknowledge `upload_source_deleted_at`. Because every object key is immutable and never
 * reused across rows, overlapping cleanups or failed-upload replacements cannot touch another
 * image's S3 objects.
 */
export async function cleanupStagedUploadSource(imageId: string): Promise<boolean> {
  return (await cleanupStagedUploadSources([imageId])) === 1
}

const STAGED_SOURCE_CLEANUP_CONCURRENCY = 4

export async function cleanupStagedUploadSources(imageIds: readonly string[]): Promise<number> {
  if (!imageIds.length) return 0
  const { rows } = await write<RecoverableStagedSource>(
    `/* cleanupStagedUploadSource:read */
    SELECT id, s3_key, sha_256, upload_staged_at, upload_promoted_at,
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
  const terminalIds: string[] = []
  const activeIds: string[] = []
  for (let offset = 0; offset < rows.length; offset += STAGED_SOURCE_CLEANUP_CONCURRENCY) {
    const chunk = rows.slice(offset, offset + STAGED_SOURCE_CLEANUP_CONCURRENCY)
    // oxlint-disable-next-line no-await-in-loop -- cap concurrent S3 deletions per sweep
    const deleted = await Promise.all(chunk.map(deleteStagedSource))
    for (const image of deleted) {
      if (!image) continue
      if (image.terminal) terminalIds.push(image.id)
      else activeIds.push(image.id)
    }
  }
  if (!terminalIds.length && !activeIds.length) return 0
  // Recheck each image's observed state after storage I/O before acknowledging it.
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
      WHERE upload_source_deleted_at IS NULL
        AND (
          (id = ANY($1::uuid[]) AND (deleted_at IS NOT NULL OR upload_failed_at IS NOT NULL))
          OR (
            id = ANY($2::uuid[])
            AND deleted_at IS NULL
            AND upload_failed_at IS NULL
          )
        )
    `,
    [terminalIds, activeIds],
  )
  return result.rowCount ?? 0
}

async function deleteStagedSource(image: RecoverableStagedSource) {
  const terminal = image.deleted_at !== null || image.upload_failed_at !== null
  try {
    if (terminal) {
      await deleteKnownImageStorageFromS3(image)
    } else {
      await deleteImageUploadSourceFromS3(image)
    }
  } catch (err) {
    onError(err as Error)
    return undefined
  }
  return { id: image.id, terminal }
}
