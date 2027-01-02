import sql, { type SQLStatement } from 'sql-template-strings'
import type { RssFeedItemFeedType } from '../../types.mts'
import { buildItemTopicPredicateMatch } from './item-membership.mts'
import { buildActiveFollowedRssFeed, buildActiveFollowedTopic } from './viewer-membership.mts'

function buildFollowedSourceMatch(itemId: SQLStatement, proxyOnly: boolean): SQLStatement {
  return sql`COALESCE((SELECT TRUE FROM rss_feed_item_sources source
    WHERE source.rss_feed_item_id = `
    .append(itemId)
    .append(sql` AND `)
    .append(buildActiveFollowedRssFeed(sql`source.rss_feed_id`, proxyOnly))
    .append(sql` LIMIT 1), FALSE)`)
}

function buildFollowedTopicMatch(itemId: SQLStatement, proxyOnly: boolean): SQLStatement {
  return buildItemTopicPredicateMatch(
    itemId,
    topicId => buildActiveFollowedTopic(topicId, proxyOnly),
    true,
  )
}

/** `all` is the owner's source-or-topic union for this personalized RSS feed. */
export function appendFollowMembershipFilter(
  query: SQLStatement,
  itemId: SQLStatement,
  score: SQLStatement,
  feedType: RssFeedItemFeedType,
  minScoreFollowRssFeeds: number,
  minScoreFollowTopics: number,
): void {
  const proxyOnly = feedType === 'follow_communities'
  const source = sql`(`
    .append(score)
    .append(sql` >= ${minScoreFollowRssFeeds} AND `)
    .append(buildFollowedSourceMatch(itemId, proxyOnly))
    .append(sql`)`)
  const topic = sql`(`
    .append(score)
    .append(sql` >= ${minScoreFollowTopics} AND `)
    .append(buildFollowedTopicMatch(itemId, proxyOnly))
    .append(sql`)`)
  query.append(sql` AND (`)
  if (feedType === 'follow_rss_feeds') query.append(source)
  else if (feedType === 'follow_topics') query.append(topic)
  else
    query
      .append(source)
      .append(sql` OR `)
      .append(topic)
  query.append(sql`)`)
}
