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
  const rssFollows = sql`FROM relation__user__follow__rss_feed follow`
  const topicFollows = sql`FROM relation__user__follow__topic follow`
  const sources = fromFollow(
    rssFollows,
    sql`SELECT source.rss_feed_item_id AS item_id
      FROM rss_feed_item_sources source
      WHERE source.rss_feed_id = follow.object_id
        AND source.rss_feed_item_id >= ${itemCutoffId}::uuid`,
    probeLimit,
  )
  if (feedType === 'follow_rss_feeds') return sources

  const topics = fromFollow(
    topicFollows,
    sql`SELECT category.rss_feed_item_id AS item_id
      FROM rss_feed_item_categories category
      WHERE category.topic_id = follow.object_id
        AND category.rss_feed_item_id >= ${itemCutoffId}::uuid`,
    probeLimit,
  )
    .append(sql` UNION ALL `)
    .append(
      fromFollow(
        topicFollows,
        sql`SELECT relation.subject_id AS item_id
          FROM relation__rss_feed_item__category__topic relation
          WHERE relation.object_id = follow.object_id
            AND relation.subject_id >= ${itemCutoffId}::uuid
            AND relation.deleted_at IS NULL AND relation.votes_score_net > 0`,
        probeLimit,
      ),
    )
    // Charge the alias keys before probing them, even when no recent relation exists.
    .append(sql` UNION ALL SELECT NULL::uuid AS item_id FROM followed_aliases
      UNION ALL SELECT link.item_id FROM followed_aliases alias
      CROSS JOIN LATERAL (
        SELECT relation.subject_id AS item_id
        FROM relation__rss_feed_item__category__topic_alias relation
        WHERE relation.object_id = alias.id
          AND relation.subject_id >= ${itemCutoffId}::uuid
          AND relation.deleted_at IS NULL AND relation.votes_score_net > 0
        LIMIT ${probeLimit}
      ) link`)
  if (feedType === 'follow_topics') return topics
  return sources.append(sql` UNION ALL `).append(topics)
}

function fromFollow(follows: SQLStatement, links: SQLStatement, probeLimit: number): SQLStatement {
  const query = sql`SELECT link.item_id `
    .append(follows)
    .append(sql` CROSS JOIN LATERAL (`)
    .append(links)
  // The count probe can stop inside each follow's index range, even for a popular topic.
  query.append(sql` LIMIT ${probeLimit}`)
  return query.append(sql`) link
    WHERE follow.subject_id = (SELECT user_id FROM viewer_scope) AND follow.deleted_at IS NULL`)
}
