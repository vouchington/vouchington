import type { TransactionQuery } from '@data-stores/psql'
import type { Cursor } from './import-retention-cursor.mts'
const MIN_UUIDV7 = '00000000-0000-7000-8000-000000000000'

export async function deleteImportDiscoveryPage(
  query: TransactionQuery,
  batchId: string,
  cursor: Cursor,
  batchSize: number,
): Promise<{ deleted: number; cursor: Cursor }> {
  let deleted = 0
  const { rows } = await query<{ import_row_id: string; discovery_url_id: string }>(
    `/* selectImportDiscoveryRetentionPage */
       SELECT import_row_id, discovery_url_id
       FROM user_rss_feed_import_row_discoveries
       WHERE batch_id = $1
         AND (import_row_id, discovery_url_id) > ($2::uuid, $3::uuid)
       ORDER BY import_row_id, discovery_url_id LIMIT $4`,
    [
      batchId,
      cursor.cursor_row_id ?? MIN_UUIDV7,
      cursor.cursor_discovery_url_id ?? MIN_UUIDV7,
      batchSize + 1,
    ],
  )
  const page = rows.slice(0, batchSize)
  if (page.length > 0) {
    const { rowCount } = await query(
      `/* deleteImportDiscoveryRetentionPage */
         DELETE FROM user_rss_feed_import_row_discoveries
         WHERE batch_id = $1 AND (import_row_id, discovery_url_id) IN (
           SELECT * FROM unnest($2::uuid[], $3::uuid[])
         )`,
      [batchId, page.map(row => row.import_row_id), page.map(row => row.discovery_url_id)],
    )
    deleted = rowCount ?? 0
  }
  const last = page.at(-1)
  return {
    deleted,
    cursor:
      last && rows.length > batchSize
        ? {
            ...cursor,
            cursor_row_id: last.import_row_id,
            cursor_discovery_url_id: last.discovery_url_id,
          }
        : { ...cursor, phase: 'rows', cursor_row_id: null, cursor_discovery_url_id: null },
  }
}
