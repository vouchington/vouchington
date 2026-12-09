import sql, { type SQLStatement } from 'sql-template-strings'
import { appendCandidatePredicate, type FeedPageQueryOptions } from './build-page-query.mts'

/**
 * The CTE `window_items`: the viewer's next `windowLimit` eligible direct feed items from the
 * page's cursor, newest first, with the page walk's own cutoffs and candidate predicate but
 * without its newer-sibling probe, so the older members of a story that the page collapses into
 * one row are read here. The walk stops after `windowLimit` rows whatever the story sizes, so a
 * member beyond the window is not seen. `windowLimit` is trusted code, never user text.
 */
export function buildFeedStoryWindowCte(
  options: FeedPageQueryOptions,
  windowLimit: number,
): SQLStatement {
  if (!Number.isInteger(windowLimit) || windowLimit < 1)
    throw new Error(`Invalid story window limit: ${windowLimit}`)
  const query = sql`window_items AS MATERIALIZED (
    SELECT feed_item.id, feed_item.story_id,
      COALESCE(feed_item.votes_score_sort, 0) AS rank_score
    FROM rss_feed_items feed_item
    WHERE ${options.includeDirectItems}
      AND feed_item.published_at >= ${options.cutoffDate}
      AND feed_item.id >= ${options.itemCutoffId}::uuid`
  if (options.cursorSortAt && options.cursorId)
    query.append(sql` AND (feed_item.published_at, feed_item.id)
      < (${options.cursorSortAt}::timestamptz, ${options.cursorId}::uuid)`)
  query.append(sql` AND `)
  appendCandidatePredicate(query, sql`feed_item`, options, true)
  query.append(`
    ORDER BY feed_item.published_at DESC, feed_item.id DESC
    LIMIT ${windowLimit}
  )`)
  return query
}
