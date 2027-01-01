import sql, { type SQLStatement } from 'sql-template-strings'

export function appendRssFeedItemsPageClauses(query: SQLStatement, safeLimit: number) {
  query.append(sql`
      ORDER BY deduped_rss_feed_items.published_at DESC, deduped_rss_feed_items.id DESC
      LIMIT `)
  query.append(String(safeLimit + 1))
  query.append(sql`
    ),
    rss_feed_items_page_info AS (
      SELECT COUNT(*)::int > `)
  query.append(String(safeLimit))
  query.append(sql` AS has_next_page
      FROM limited_rss_feed_items
    )
    SELECT
      limited_rss_feed_items.id,
      limited_rss_feed_items.published_at,
      to_char(limited_rss_feed_items.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_published_at,
      limited_rss_feed_items.story_id,
      rss_feed_items_page_info.has_next_page
    FROM limited_rss_feed_items
    CROSS JOIN rss_feed_items_page_info
    ORDER BY limited_rss_feed_items.published_at DESC, limited_rss_feed_items.id DESC
    LIMIT `)
  query.append(String(safeLimit))
}

export function appendUnreadPageClauses(
  query: SQLStatement,
  safeLimit: number,
  candidateLimit: number,
) {
  query.append(sql`
      ORDER BY published_at DESC, id DESC LIMIT ${safeLimit + 1}
    ),
    page_info AS (
      SELECT (SELECT COUNT(*) FROM limited_rss_feed_items) > ${safeLimit} AS has_next_page
    ),
    raw_end AS (
      SELECT id, published_at FROM unread_candidate_window
      WHERE (SELECT COUNT(*) FROM raw_rss_feed_items) > ${candidateLimit}
      ORDER BY published_at ASC, id ASC LIMIT 1
    )
    SELECT item.id, item.published_at, item.story_id,
      to_char(item.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_published_at,
      page_info.has_next_page,
      raw_end.id AS raw_end_id,
      to_char(raw_end.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS raw_end_published_at
    FROM page_info
    LEFT JOIN raw_end ON TRUE
    LEFT JOIN limited_rss_feed_items item ON TRUE
    ORDER BY item.published_at DESC, item.id DESC LIMIT ${safeLimit}
  `)
}
