import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Locks one RSS item in the caller's transaction; false when another transaction holds it. */
export async function tryLockRssFeedItemForTest(
  query: QueryExecutor,
  id: string,
): Promise<boolean> {
  const { rows } = await query<{ id: string }>(sql`/* tryLockRssFeedItemForTest */
    SELECT id FROM rss_feed_items WHERE id = ${id} FOR NO KEY UPDATE SKIP LOCKED`)
  return rows.length === 1
}
