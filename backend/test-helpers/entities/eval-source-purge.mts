import type { TransactionQuery } from '@data-stores/psql'

// A physical purge must detach its references while the source timestamp is still
// readable. The FK rejects a concurrent capture instead of silently losing its clock.
export async function detachEvalSourcesForPurge(
  query: TransactionQuery,
  source: 'post' | 'rss',
  ids: readonly string[],
) {
  const limit = 100
  const detachPage = () =>
    source === 'post'
      ? query(
          `/* detachEvalPosts */
     WITH RECURSIVE purged(id) AS (
       SELECT unnest($1::uuid[])
       UNION
       SELECT child.id FROM posts child JOIN purged parent
         ON child.parent_post_id = parent.id OR child.root_post_id = parent.id
     )
     UPDATE eval_cases c SET source_post_id = NULL,
       source_deleted_at = COALESCE(c.source_deleted_at, p.deleted_at, CURRENT_TIMESTAMP)
     FROM posts p WHERE p.id = c.source_post_id AND c.id IN (
       SELECT id FROM eval_cases WHERE source_post_id IN (SELECT id FROM purged) LIMIT $2
     )`,
          [ids, limit],
        )
      : query(
          `/* detachEvalItems */
     UPDATE eval_cases c SET source_rss_feed_item_id = NULL,
       source_deleted_at = COALESCE(c.source_deleted_at, i.deleted_at, CURRENT_TIMESTAMP)
     FROM rss_feed_items i WHERE i.id = c.source_rss_feed_item_id AND c.id IN (
       SELECT id FROM eval_cases WHERE source_rss_feed_item_id = ANY($1::uuid[]) LIMIT $2
     )`,
          [ids, limit],
        )
  let count
  do {
    count = (await detachPage()).rowCount
  } while (count === limit)
}
