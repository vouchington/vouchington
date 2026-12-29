import type { beginTransaction } from '@data-stores/psql'
import onError from '@modules/on-error'
import sql from 'sql-template-strings'

export async function acknowledgeDeletionPage(
  startTransaction: typeof beginTransaction,
  imageId: string,
  postIds: readonly string[],
  fallbackCursor: string | null,
): Promise<{ complete: boolean; currentCursor: string | null }> {
  await using admission = await startTransaction()
  await admission(
    sql`/* processImageDeletionPage:acknowledge */ DELETE FROM image_deletion_post_updates WHERE image_id = ${imageId} AND post_id = ANY(${postIds}::uuid[])`,
  )
  const { rows: completedRows } = await admission<{
    id: string
  }>(sql`/* processImageDeletionPage:complete */
    UPDATE images
    SET deletion_posts_completed_at = CURRENT_TIMESTAMP,
        upload_source_deleted_at = NULL
    WHERE id = ${imageId}
      AND deleted_at IS NOT NULL
      AND deletion_posts_completed_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM image_deletion_post_updates WHERE image_id = ${imageId}
      )
      AND NOT EXISTS (
        SELECT 1 FROM post_images
        WHERE image_id = ${imageId}
          AND (images.deletion_post_cursor IS NULL OR post_id > images.deletion_post_cursor)
      )
    RETURNING id`)
  let complete = completedRows.length === 1
  let currentCursor = fallbackCursor
  if (!complete) {
    const { rows: statusRows } = await admission<{
      deletion_post_cursor: string | null
      deletion_posts_completed_at: Date | null
    }>(sql`/* processImageDeletionPage:status */
      SELECT deletion_post_cursor, deletion_posts_completed_at
      FROM images WHERE id = ${imageId}`)
    const status = statusRows[0]
    complete = status?.deletion_posts_completed_at != null
    currentCursor = status?.deletion_post_cursor ?? fallbackCursor
  }
  await admission.commit()
  return { complete, currentCursor }
}

/** CSAM admission failures retain the durable fence and receipt for maintenance recovery. */
export async function admitDeletionEffect(
  admit: () => Promise<unknown>,
  reportFailure: true | undefined,
): Promise<boolean> {
  try {
    await admit()
    return true
  } catch (err) {
    if (!reportFailure) throw err
    onError(err as Error)
    return false
  }
}
