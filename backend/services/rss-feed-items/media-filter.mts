import sql, { type SQLStatement } from 'sql-template-strings'
import { displayCrawlSql } from './display-crawl-sql.mts'
import type { SearchRssFeedItemsOptions } from './search-types.mts'

/** Mixed lists keep link cards. Video-only lists require a player before ranking and paging. */
export function rssMediaFilter(
  item: SQLStatement,
  types: NonNullable<SearchRssFeedItemsOptions['media_types']>,
) {
  const filter = sql``
    .append(item)
    .append(sql`.media_type = ANY(${types}::rss_feed_item_media_types[])`)
  if (!types.every(type => type === 'video')) return filter
  return filter
    .append(sql` AND (`)
    .append(item)
    .append(sql`.playback = 'direct' OR (
    SELECT CASE
      WHEN display.playback = 'direct' THEN TRUE
      WHEN display.playback = 'peertube' AND `)
    .append(item)
    .append(sql`.playback = 'peertube' THEN TRUE
      ELSE display.embed_oembed_resolved_at IS NULL AND `)
    .append(item)
    .append(sql`.playback IN ('preset', 'peertube')
    END
    FROM (
      SELECT COALESCE(u.canonical_url_id, u.id) AS canonical_id
      FROM urls u WHERE u.id = `)
    .append(item)
    .append(sql`.url_id
    ) cu
    LEFT JOIN LATERAL (
      SELECT c.playback, c.embed_oembed_resolved_at
    `)
    .append(displayCrawlSql).append(sql`
    ) display ON TRUE
  ))`)
}
