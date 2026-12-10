import sql, { type SQLStatement } from 'sql-template-strings'
import { appendCandidatePredicate, type FeedPageQueryOptions } from './build-page-query.mts'

/**
 * The CTE `window_items`: the viewer's next `windowLimit` eligible direct feed items from the
 * page's cursor, newest first, with the page walk's own cutoffs and candidate predicate but
 * without its newer-sibling probe, so the older members of a story that the page collapses into
 * one row are read here.
 *
 * The page walk is bounded by the seven-day horizon and by its page size of kept rows, with no
 * cap on rows read, so a sparsely following viewer in a busy stream reads far more rows than the
 * page keeps. The window adds its own explicit bound: the inner index-only scan of the
 * `published_at, id` index keeps at most `scanLimit` candidate ids in walk order (index entries its
 * cutoff check rejects do not count), and only those rows are fetched and tested for eligibility,
 * so a window cut short by the scan limit yields fewer siblings. A member beyond the window or the scan is not seen.
 * `windowLimit` and `scanLimit` are trusted code, never user text.
 */
export function buildFeedStoryWindowCte(
  options: FeedPageQueryOptions,
  windowLimit: number,
  scanLimit: number,
): SQLStatement {
  for (const limit of [windowLimit, scanLimit])
    if (!Number.isInteger(limit) || limit < 1)
      throw new Error(`Invalid story window limit: ${limit}`)
  const query = sql`window_items AS MATERIALIZED (
    SELECT feed_item.id, feed_item.story_id,
      COALESCE(feed_item.votes_score_sort, 0) AS rank_score
    FROM (
      SELECT scanned.id, scanned.published_at
      FROM rss_feed_items scanned
      WHERE ${options.includeDirectItems}
        AND scanned.published_at >= ${options.cutoffDate}
        AND scanned.deleted_at IS NULL
        AND scanned.id >= ${options.itemCutoffId}::uuid`
  if (options.cursorSortAt && options.cursorId)
    query.append(sql` AND (scanned.published_at, scanned.id)
        < (${options.cursorSortAt}::timestamptz, ${options.cursorId}::uuid)`)
  query.append(`
      ORDER BY scanned.published_at DESC, scanned.id DESC
      LIMIT ${scanLimit}
    ) bounded
    JOIN rss_feed_items feed_item ON feed_item.id = bounded.id
    WHERE `)
  appendCandidatePredicate(query, sql`feed_item`, options, true)
  query.append(`
    ORDER BY bounded.published_at DESC, bounded.id DESC
    LIMIT ${windowLimit}
  )`)
  return query
}
