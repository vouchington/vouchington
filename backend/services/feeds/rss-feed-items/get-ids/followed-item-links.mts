import sql, { type SQLStatement } from 'sql-template-strings'
import type { RssFeedItemFeedType } from '../../types.mts'

/**
 * Enumerate recent links from direct follows. The page's eligibility predicate still decides
 * whether each item qualifies, including active targets, score thresholds and story placement.
 */
export function buildFollowedItemLinks(
  feedType: RssFeedItemFeedType,
  itemCutoffId: string,
  probeLimit: number,
): SQLStatement {
  const sources = sql`SELECT link.item_id
    FROM relation__user__follow__rss_feed follow
    CROSS JOIN LATERAL (
      SELECT source.rss_feed_item_id AS item_id
      FROM rss_feed_item_sources source
      WHERE source.rss_feed_id = follow.object_id
        AND source.rss_feed_item_id >= ${itemCutoffId}::uuid
      LIMIT ${probeLimit}
    ) link
    WHERE follow.subject_id = (SELECT user_id FROM viewer_scope) AND follow.deleted_at IS NULL`
  if (feedType === 'follow_rss_feeds') return sources

  // Probe each index with the bounded key set instead of restarting it for every quiet topic.
  const topics = sql`SELECT category.rss_feed_item_id AS item_id
    FROM rss_feed_item_categories category
    WHERE category.topic_id = ANY(ARRAY(SELECT object_id FROM followed_topics))
      AND category.rss_feed_item_id >= ${itemCutoffId}::uuid
    UNION ALL
    SELECT relation.subject_id AS item_id
    FROM relation__rss_feed_item__category__topic relation
    WHERE relation.object_id = ANY(ARRAY(SELECT object_id FROM followed_topics))
      AND relation.subject_id >= ${itemCutoffId}::uuid
      AND relation.deleted_at IS NULL AND relation.votes_score_net > 0
    UNION ALL
    SELECT relation.subject_id AS item_id
    FROM relation__rss_feed_item__category__topic_alias relation
    WHERE (SELECT within_cap FROM alias_budget)
      AND relation.object_id = ANY(ARRAY(SELECT id FROM followed_aliases))
      AND relation.subject_id >= ${itemCutoffId}::uuid
      AND relation.deleted_at IS NULL AND relation.votes_score_net > 0`
  if (feedType === 'follow_topics') return topics
  return sources.append(sql` UNION ALL `).append(topics)
}
