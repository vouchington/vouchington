import sql from 'sql-template-strings'
import type { SearchRssFeedsOptions } from './types.mts'
import { mutedPublisherTypeFilter } from './search-publisher-types.mts'

type TrendingOptions = Pick<
  SearchRssFeedsOptions,
  'current_user_id' | 'feed_type' | 'limit' | 'time_range' | 'cursorScore' | 'cursorId'
>

/**
 * The trending page: reads the ranking window of mv_trending_rss_feeds (window_name, score, id)
 * in index order, for one feed type or all of them. The MV holds enabled, discoverable feeds.
 */
export const trendingRssFeedCandidates = ({
  current_user_id,
  feed_type,
  limit = 100,
  time_range = 'week',
  cursorScore,
  cursorId,
}: TrendingOptions) => {
  const query = sql`/* searchRssFeeds */
    WITH rss_feed_ids AS MATERIALIZED (
      SELECT rss_feeds.id, rss_feeds.topic_id, trending.trending_score AS cursor_score
      FROM mv_trending_rss_feeds trending
      JOIN rss_feeds ON rss_feeds.id = trending.id
      WHERE rss_feeds.deleted_at IS NULL
        AND trending.window_name = ${time_range}
        AND rss_feeds.is_enabled = TRUE`
  if (feed_type) {
    // The snapshot's type drives the index walk. The base table drops a feed that changed type since.
    query.append(sql` AND trending.feed_type = ${feed_type} AND rss_feeds.feed_type = ${feed_type}`)
  }
  if (current_user_id) query.append(sql` AND `).append(mutedPublisherTypeFilter(current_user_id))
  if (cursorScore !== undefined && cursorId) {
    query.append(
      sql` AND (trending.trending_score, trending.id) < (${cursorScore}, ${cursorId}::uuid)`,
    )
  }
  query.append(sql`
      ORDER BY trending.trending_score DESC, trending.id DESC
      LIMIT ${limit}
    )`)
  return query
}
