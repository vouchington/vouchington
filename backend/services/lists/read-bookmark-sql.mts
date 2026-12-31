import sql from 'sql-template-strings'

export type ListItemReadOptions = {
  read?: boolean
  currentUserId?: string
}

/** Preserve a cursor even if the bounded candidate window contains no unread items. */
export function appendUnreadListPage(query: ReturnType<typeof sql>, cap: number, limit: number) {
  query.append(sql` ORDER BY id DESC LIMIT ${cap}
    ),
    raw_end AS (
      SELECT id FROM marked_page
      WHERE (SELECT COUNT(*) FROM candidate_page) > ${cap}
      ORDER BY id ASC LIMIT 1
    ),
    unread_page AS (
      SELECT * FROM marked_page WHERE NOT is_read ORDER BY id DESC LIMIT ${limit + 1}
    )
    SELECT unread_page.*, raw_end.id AS raw_end_id
    FROM (SELECT 1) metadata LEFT JOIN raw_end ON TRUE LEFT JOIN unread_page ON TRUE
    ORDER BY unread_page.id DESC`)
}

export function listRowReadFlag(viewer: string) {
  return sql`CASE item_type
    WHEN 'post' THEN (SELECT EXISTS (
      SELECT 1 FROM relation__user__read__post
      WHERE subject_id = ${viewer}::uuid AND object_id = candidate_page.entity_id
        AND deleted_at IS NULL
    ))
    ELSE (SELECT EXISTS (
      SELECT 1 FROM relation__user__read__rss_feed_item
      WHERE subject_id = ${viewer}::uuid AND object_id = candidate_page.entity_id
        AND deleted_at IS NULL
    )) END`
}

export function appendReadPredicate(
  query: ReturnType<typeof sql>,
  itemType: 'post' | 'rss_feed_item',
  options: ListItemReadOptions,
): void {
  if (options.read === undefined || !options.currentUserId) return
  const userId = options.currentUserId
  const predicate =
    itemType === 'post'
      ? sql`(SELECT EXISTS (
          SELECT 1 FROM relation__user__read__post
          WHERE subject_id = ${userId}::uuid AND object_id = li.post_id AND deleted_at IS NULL))`
      : sql`(SELECT EXISTS (
          SELECT 1 FROM relation__user__read__rss_feed_item
          WHERE subject_id = ${userId}::uuid AND object_id = li.rss_feed_item_id
            AND deleted_at IS NULL))`
  query.append(options.read ? sql` AND ` : sql` AND NOT `).append(predicate)
}
