import sql from 'sql-template-strings'

export type ListItemReadOptions = {
  includeRootPostType?: boolean
  unreadKeys?: boolean
  read?: boolean
  currentUserId?: string
}

/** Bound membership first. Only unread keys proceed to the ordinary visibility and label queries. */
export function unreadListWindow(
  list: string,
  viewer: string,
  after: string | undefined,
  cap: number,
  rssOnly: boolean,
) {
  const cursor = after ? sql` AND id < ${after}::uuid` : sql``
  const query = sql`raw_keys AS MATERIALIZED (SELECT * FROM (`
  if (!rssOnly)
    query
      .append(sql`(SELECT id, post_id, NULL::uuid AS rss_feed_item_id
    FROM user_list_posts WHERE user_list_id = ${list}::uuid AND removed_at IS NULL`)
      .append(cursor)
      .append(sql` ORDER BY id DESC LIMIT ${cap + 1}) UNION ALL `)
  return query
    .append(sql`(SELECT id, NULL::uuid AS post_id, rss_feed_item_id
    FROM user_list_rss_feed_items WHERE user_list_id = ${list}::uuid AND removed_at IS NULL`)
    .append(cursor).append(sql` ORDER BY id DESC LIMIT ${cap + 1})
    ) membership ORDER BY id DESC LIMIT ${cap + 1}
  ), scanned AS MATERIALIZED (
    SELECT * FROM raw_keys ORDER BY id DESC LIMIT ${cap}
  ), unread_keys AS MATERIALIZED (
    SELECT id, post_id, rss_feed_item_id FROM scanned WHERE
      (post_id IS NULL OR post_id NOT IN (
        SELECT object_id FROM relation__user__read__post WHERE subject_id = ${viewer}::uuid
        AND deleted_at IS NULL AND object_id = ANY(ARRAY(SELECT post_id FROM scanned WHERE post_id IS NOT NULL))
      )) AND (rss_feed_item_id IS NULL OR rss_feed_item_id NOT IN (
        SELECT object_id FROM relation__user__read__rss_feed_item WHERE subject_id = ${viewer}::uuid
        AND deleted_at IS NULL AND object_id = ANY(ARRAY(SELECT rss_feed_item_id FROM scanned WHERE rss_feed_item_id IS NOT NULL))
      ))
  ), raw_end AS (
    SELECT id FROM scanned WHERE (SELECT count(*) FROM raw_keys) > ${cap}
    ORDER BY id ASC LIMIT 1
  ), `)
}

export function appendListReadState(
  query: ReturnType<typeof sql>,
  viewer: string | undefined,
  unread: boolean,
) {
  if (unread) {
    query.append(sql` SELECT candidate_page.*, false AS is_read, raw_end.id AS raw_end_id
      FROM (SELECT 1) metadata LEFT JOIN raw_end ON TRUE LEFT JOIN candidate_page ON TRUE
      ORDER BY candidate_page.id DESC`)
  } else {
    query.append(sql` SELECT candidate_page.*, `)
    query.append(viewer ? listRowReadFlag(viewer) : sql`NULL::boolean`)
    query.append(sql` AS is_read FROM candidate_page ORDER BY id DESC`)
  }
}

export function listRowReadFlag(viewer: string) {
  return sql`CASE candidate_page.item_type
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
