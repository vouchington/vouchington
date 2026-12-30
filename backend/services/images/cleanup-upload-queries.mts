import sql from 'sql-template-strings'
import type { TransactionQuery } from '@data-stores/psql'
import type {
  UploadCleanupKey,
  UploadCleanupPhase,
  UploadCleanupWindow,
} from '@queues/content-analysis/types'

type UploadCleanupPageRow = { id: string; staged_at: string }

/** Keep these predicates aligned with the three partial indexes in the canonical image creator. */
export function uploadCleanupPredicate(phase: UploadCleanupPhase) {
  if (phase === 'staged')
    return sql`upload_staged_at IS NOT NULL
      AND upload_source_deleted_at IS NULL
      AND (deleted_at IS NULL OR deletion_posts_completed_at IS NOT NULL)
      AND (quarantine_pending_at IS NULL OR quarantined_at IS NOT NULL)
      AND (deleted_at IS NOT NULL OR upload_failed_at IS NOT NULL
        OR upload_completed_at IS NOT NULL
        OR (upload_started_at IS NOT NULL AND sha_256 IS NOT NULL
          AND upload_promoted_at IS NOT NULL))`
  if (phase === 'recovery')
    return sql`upload_staged_at IS NOT NULL AND deleted_at IS NULL
      AND upload_started_at IS NOT NULL AND upload_completed_at IS NULL
      AND upload_failed_at IS NULL AND sha_256 IS NOT NULL
      AND upload_promoted_at IS NOT NULL`
  return sql`upload_staged_at IS NOT NULL AND deleted_at IS NULL
    AND upload_completed_at IS NULL AND upload_failed_at IS NULL
    AND NOT (upload_started_at IS NOT NULL AND sha_256 IS NOT NULL
      AND upload_promoted_at IS NOT NULL)`
}

export async function captureUploadCleanupUpper(
  transaction: TransactionQuery,
  phase: UploadCleanupPhase,
  cutoff: string,
): Promise<UploadCleanupKey | null> {
  if (phase === 'retiredStorage') {
    const { rows } = await transaction<UploadCleanupPageRow>(sql`/* captureRetiredStorageUpper */
      SELECT id, to_char(retired_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS staged_at
      FROM image_storage_objects
      WHERE retired_at IS NOT NULL
      ORDER BY retired_at DESC, id DESC LIMIT 1`)
    return rows[0] ? { id: rows[0].id, stagedAt: rows[0].staged_at } : null
  }
  const query = sql`/* captureUploadCleanupUpper */
    SELECT id, to_char(upload_staged_at AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS staged_at
    FROM images WHERE `.append(uploadCleanupPredicate(phase))
  query.append(sql` AND upload_staged_at < ${cutoff}::timestamptz
    ORDER BY upload_staged_at DESC, id DESC LIMIT 1`)
  const { rows } = await transaction<UploadCleanupPageRow>(query)
  return rows[0] ? { id: rows[0].id, stagedAt: rows[0].staged_at } : null
}

export type RetiredImageStorageRow = { id: string; s3_key: string; staged_at: string }

/** Bounded page of retired storage objects whose S3 delete failed or never ran. */
export async function readRetiredImageStoragePage(
  transaction: TransactionQuery,
  window: UploadCleanupWindow,
  batchSize: number,
): Promise<RetiredImageStorageRow[]> {
  if (!window.upper || window.done) return []
  const query = sql`/* readRetiredImageStoragePage */
    SELECT id, s3_key,
      to_char(retired_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS staged_at
    FROM image_storage_objects
    WHERE retired_at IS NOT NULL
      AND (retired_at, id) <= (${window.upper.stagedAt}::timestamptz, ${window.upper.id}::uuid)`
  if (window.after)
    query.append(sql` AND (retired_at, id) >
      (${window.after.stagedAt}::timestamptz, ${window.after.id}::uuid)`)
  query.append(sql` ORDER BY retired_at, id LIMIT ${batchSize + 1}`)
  const { rows } = await transaction<RetiredImageStorageRow>(query)
  return rows
}

/** The extra row is a continuation witness, never an effect or a saved cursor position. */
export async function readUploadCleanupPage(
  transaction: TransactionQuery,
  phase: UploadCleanupPhase,
  cutoff: string,
  window: UploadCleanupWindow,
  batchSize: number,
): Promise<UploadCleanupPageRow[]> {
  if (!window.upper || window.done) return []
  const query = sql`/* readUploadCleanupPage */
    SELECT id,
      to_char(upload_staged_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS staged_at
    FROM images WHERE `.append(uploadCleanupPredicate(phase))
  query.append(sql` AND upload_staged_at < ${cutoff}::timestamptz
    AND (upload_staged_at, id) <= (${window.upper.stagedAt}::timestamptz, ${window.upper.id}::uuid)`)
  if (window.after)
    query.append(sql` AND (upload_staged_at, id) >
      (${window.after.stagedAt}::timestamptz, ${window.after.id}::uuid)`)
  query.append(sql` ORDER BY upload_staged_at, id LIMIT ${batchSize + 1}`)
  const { rows } = await transaction<UploadCleanupPageRow>(query)
  return rows
}
