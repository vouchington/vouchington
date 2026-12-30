import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import onError from '@modules/on-error'
import { isUUID } from '@modules/utils'
import { deleteImageRenders } from './s3.mts'
import { deleteImageObjectFromS3 } from './s3-upload-lifecycle.mts'

const MAX_ATTACH_ATTEMPTS = 3

export type ImageStorageObject = { id: string; s3_key: string }

export type RetireImageStorageResult = {
  retired: boolean
  storageObjectId: string | null
  s3Key: string
}

export function isContentAddressedImageS3Key(sha256: Buffer, s3Key: string): boolean {
  const prefix = `${sha256.toString('hex')}-`
  if (!s3Key.startsWith(prefix)) return false
  return isUUID(s3Key.slice(prefix.length))
}

/**
 * Attach the upload to the active storage object for `sha256`, minting a new
 * `<sha256 hex>-<id>` row if none is active or if a concurrent delete retired it.
 */
export async function attachActiveImageStorageObject(
  transaction: TransactionQuery,
  sha256: Buffer,
): Promise<ImageStorageObject> {
  for (let attempt = 0; attempt < MAX_ATTACH_ATTEMPTS; attempt++) {
    // oxlint-disable-next-line no-await-in-loop -- bounded retry when a concurrent retirement happens between INSERT and SELECT
    await transaction(
      `/* attachActiveImageStorageObject:insert */
      INSERT INTO image_storage_objects (id, sha_256, s3_key)
      SELECT minted.id, $1, encode($1, 'hex') || '-' || minted.id::text
      FROM (SELECT uuidv7() AS id) minted
      ON CONFLICT (sha_256) WHERE retired_at IS NULL DO NOTHING
      `,
      [sha256],
    )
    // lock-reason: prevents: retiring the active storage object while an upload attaches to it; writer: attachActiveImageStorageObject and retireImageStorageObjectIfUnused.
    // oxlint-disable-next-line no-await-in-loop -- bounded retry when a concurrent retirement happens between INSERT and SELECT
    const { rows } = await transaction<ImageStorageObject>(
      `/* attachActiveImageStorageObject:lock */
      SELECT id, s3_key
      FROM image_storage_objects
      WHERE sha_256 = $1 AND retired_at IS NULL
      FOR NO KEY UPDATE
      `,
      [sha256],
    )
    if (rows[0]) return rows[0]
  }
  throw new Error('Failed to attach active image storage object after concurrent retirements')
}

/**
 * Lock the storage object row for `s3Key`, then check in a separate READ COMMITTED
 * statement whether any live, processing, or quarantine-pending image still uses it.
 */
export async function retireImageStorageObjectIfUnused(
  s3Key: string,
  options?: { query?: TransactionQuery },
): Promise<RetireImageStorageResult> {
  await using owned = options?.query ? undefined : await beginTransaction()
  const transaction = options?.query ?? owned!
  // lock-reason: prevents: retiring an active shared S3 object while an upload attaches to it; writer: attachActiveImageStorageObject and retireImageStorageObjectIfUnused.
  const { rows: lockedRows } = await transaction<{
    id: string
    sha_256: Buffer
    s3_key: string
    retired_at: Date | null
  }>(
    `/* retireImageStorageObjectIfUnused:lock */
    SELECT id, sha_256, s3_key, retired_at
    FROM image_storage_objects
    WHERE s3_key = $1
    FOR NO KEY UPDATE
    `,
    [s3Key],
  )
  const existing = lockedRows[0]
  if (existing?.retired_at) {
    await owned?.commit()
    return { retired: true, storageObjectId: existing.id, s3Key: existing.s3_key }
  }
  if (existing) {
    const { rows: retiredRows } = await transaction<{ id: string; s3_key: string }>(
      `/* retireImageStorageObjectIfUnused:retire */
      UPDATE image_storage_objects
      SET retired_at = CURRENT_TIMESTAMP
      WHERE id = $1
        AND retired_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM images
          WHERE sha_256 = $2
            AND s3_key = $3
            AND (
              (deleted_at IS NULL AND upload_failed_at IS NULL)
              OR (quarantine_pending_at IS NOT NULL AND quarantined_at IS NULL)
            )
        )
      RETURNING id, s3_key
      `,
      [existing.id, existing.sha_256, existing.s3_key],
    )
    await owned?.commit()
    if (retiredRows[0]) {
      return { retired: true, storageObjectId: retiredRows[0].id, s3Key: retiredRows[0].s3_key }
    }
    return { retired: false, storageObjectId: existing.id, s3Key: existing.s3_key }
  }

  // No storage row exists: there is no registered shared object to retire or delete.
  await owned?.commit()
  return { retired: false, storageObjectId: null, s3Key }
}

/** Delete a retired key and its renders from S3 without touching its tracking row. */
export async function deleteRetiredImageStorageObjectsFromS3(s3Key: string): Promise<void> {
  await Promise.all([deleteImageObjectFromS3(s3Key), deleteImageRenders(s3Key)])
}

/** Remove tracking rows for retired storage objects whose S3 deletions succeeded. */
export async function removeRetiredImageStorageObjectRows(
  storageObjectIds: readonly string[],
): Promise<void> {
  if (storageObjectIds.length === 0) return
  await write(
    `/* deleteRetiredImageStorageObjectFromS3:remove */
    DELETE FROM image_storage_objects
    WHERE id = ANY($1::uuid[]) AND retired_at IS NOT NULL
    `,
    [storageObjectIds],
  )
}

/** Delete a retired key and its renders from S3, then remove its tracking row only on success. */
export async function deleteRetiredImageStorageObjectFromS3(
  s3Key: string,
  storageObjectId: string | null,
): Promise<void> {
  await deleteRetiredImageStorageObjectsFromS3(s3Key)
  if (!storageObjectId) return
  await removeRetiredImageStorageObjectRows([storageObjectId])
}

export async function retireAndDeleteSharedImageStorage(s3Key: string): Promise<boolean> {
  const result = await retireImageStorageObjectIfUnused(s3Key)
  if (!result.retired) return false
  await deleteRetiredImageStorageObjectFromS3(result.s3Key, result.storageObjectId)
  return true
}

/**
 * Clean up a rejected promotion write: delete the exact key if its storage row is
 * retired or gone; if still active, retire and delete only when no live row uses it.
 */
export async function cleanupRejectedPromotionObject(
  s3Key: string,
  onFailure?: () => Promise<void>,
): Promise<void> {
  try {
    const { rows } = await write<{ id: string; retired_at: Date | null }>(
      `/* cleanupRejectedPromotionObject:read */
      SELECT id, retired_at
      FROM image_storage_objects
      WHERE s3_key = $1
      `,
      [s3Key],
    )
    const row = rows[0]
    if (!row || row.retired_at !== null) {
      await deleteRetiredImageStorageObjectFromS3(s3Key, row?.id ?? null)
      return
    }
    await retireAndDeleteSharedImageStorage(s3Key)
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    if (onFailure) await onFailure().catch(onError)
  }
}
