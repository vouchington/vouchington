/**
 * The SQL that names the item whose sources are ranked: an outer item column, or the placeholder of a
 * statement's first bind value. Always one of these fixed strings, never input.
 */
export type RssFeedItemIdSql =
  | 'item.id'
  | 'rfi.id'
  | 'rss_feed_items.id'
  | 'i.rss_feed_item_id'
  | '$1'

/**
 * The primary source feed of an item, ranked as `view_rss_feed_items` ranks it. The view ranks every
 * live source feed first and only then hides the item when the winning feed's topic is deleted or
 * merged, so a caller that shows the item applies `topic_deleted_at IS NULL` and
 * `merged_into_topic_id IS NULL` to the row this returns, never inside it.
 */
export function primarySourceSql(itemIdSql: RssFeedItemIdSql): string {
  return `
      SELECT
        rss_feeds.id AS rss_feed_id,
        rss_feeds.is_discoverable,
        rss_feeds.declared_language,
        rss_feeds.title AS feed_title,
        topics.name AS topic_name,
        topics.slug AS topic_slug,
        topics.topic_type,
        topics.deleted_at AS topic_deleted_at,
        topics.merged_into_topic_id
      -- no-mistakes-disable-next-line postgres-required-predicates: the view ranks feeds of deleted and merged topics too, then drops the item when one wins; a caller that shows the item applies both predicates to the winner
      FROM rss_feed_item_sources
      JOIN rss_feeds ON rss_feeds.id = rss_feed_item_sources.rss_feed_id
      JOIN topics ON topics.id = rss_feeds.topic_id
      WHERE rss_feed_item_sources.rss_feed_item_id = ${itemIdSql}
        AND rss_feeds.deleted_at IS NULL
      ORDER BY
        rss_feeds.is_enabled DESC,
        rss_feeds.is_discoverable DESC,
        topics.votes_score_sort DESC,
        rss_feed_item_sources.created_at ASC
      LIMIT 1`
}
