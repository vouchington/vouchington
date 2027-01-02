import { write } from '@data-stores/psql'
import { buildPublicPostEligibilityFilter } from '@modules/feed-query-builders'
import {
  feedIsEnabledAndDiscoverableSql,
  itemHasDiscoverableSourceSql,
} from '@modules/feed-query-builders/discoverability-sql'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { VALID_RSS_POST_TYPES, type RssPostType } from '@ts-shared/feed-capabilities'
import type { RssFeedPublicationTarget } from '@voucha/types/rss-feed-publication'
import sql from 'sql-template-strings'

// A feed shows its newest entries. Without this bound, a topic merge or a feed settings change,
// which touches every old post or item, would ping the hub for all of them.
const RECENT_DAYS = 7
const DAY_MS = 24 * 60 * 60_000

// Bounds the pings of one change. Feeds past the cap still update when they are next fetched.
const MAX_TOPICS_PER_ENTRY = 50

/** The feeds that show these posts now. A post that is not public is in none of them. */
export async function listPostFeedTargets(
  postIds: readonly string[],
): Promise<RssFeedPublicationTarget[]> {
  if (postIds.length === 0) return []
  // The author of an anonymous post stays null: a ping for their feed would name them to the hub.
  const statement = sql`/* listPostFeedTargets */
    SELECT post.post_type,
      CASE WHEN post.is_anonymous THEN NULL ELSE post.created_by_id END AS user_id,
      ARRAY(
        SELECT category.object_id FROM relation__post__category__topic category
        WHERE category.subject_id = post.id
          AND category.deleted_at IS NULL
          AND category.votes_score_net > 0
        ORDER BY category.votes_score_net DESC, category.object_id
        LIMIT ${MAX_TOPICS_PER_ENTRY}
      ) AS topic_ids
    FROM UNNEST(${[...new Set(postIds)]}::uuid[]) AS input(post_id)
    JOIN posts post ON post.id = input.post_id
    JOIN posts root ON root.id = COALESCE(post.root_post_id, post.id)
    WHERE post.post_type = ANY(${VALID_RSS_POST_TYPES}::post_types[])
      AND post.id >= ${getMinUuidv7ForDate(new Date(Date.now() - RECENT_DAYS * DAY_MS))}::uuid
      AND `
  statement.append(buildPublicPostEligibilityFilter('post', 'root'))
  // Read the primary because a lagging replica could miss the new row and lose its ping.
  const { rows } = await write<{
    post_type: RssPostType
    user_id: string | null
    topic_ids: string[]
  }>(statement)
  if (rows.length === 0) return []
  return uniqueTargets([
    { scope: 'posts' },
    ...rows.flatMap(({ post_type: postType, user_id: userId, topic_ids: topicIds }) => [
      ...(userId ? [{ scope: 'posts_user' as const, id: userId, postType }] : []),
      ...topicIds.map(id => ({ scope: 'posts_topic' as const, id, postType })),
    ]),
  ])
}

/** The feeds that show these news items now. Each needs an enabled and discoverable source. */
export async function listNewsFeedTargets(
  rssFeedItemIds: readonly string[],
): Promise<RssFeedPublicationTarget[]> {
  if (rssFeedItemIds.length === 0) return []
  const statement = sql`/* listNewsFeedTargets */
    SELECT
      ARRAY(
        SELECT feed.topic_id
        FROM rss_feed_item_sources source
        JOIN rss_feeds feed ON feed.id = source.rss_feed_id
        WHERE source.rss_feed_item_id = item.id
          AND feed.topic_id IS NOT NULL
          AND feed.deleted_at IS NULL
          AND `
  statement.append(feedIsEnabledAndDiscoverableSql('feed')).append(sql`
        ORDER BY feed.topic_id
        LIMIT ${MAX_TOPICS_PER_ENTRY}
      ) AS source_topic_ids,
      ARRAY(
        SELECT category.topic_id FROM rss_feed_item_categories category
        WHERE category.rss_feed_item_id = item.id AND category.topic_id IS NOT NULL
        ORDER BY category.topic_id
        LIMIT ${MAX_TOPICS_PER_ENTRY}
      ) AS category_topic_ids
    FROM UNNEST(${[...new Set(rssFeedItemIds)]}::uuid[]) AS input(item_id)
    JOIN rss_feed_items item ON item.id = input.item_id
    WHERE item.published_at > NOW() - make_interval(days => ${RECENT_DAYS})
      AND `)
  statement.append(itemHasDiscoverableSourceSql('item.id'))
  // Read the primary because a lagging replica could miss the new row and lose its ping.
  const { rows } = await write<{ source_topic_ids: string[]; category_topic_ids: string[] }>(
    statement,
  )
  if (rows.length === 0) return []
  return uniqueTargets([
    { scope: 'news' },
    ...rows.flatMap(row => [
      ...row.source_topic_ids.map(id => ({ scope: 'news_source_topic' as const, id })),
      ...row.category_topic_ids.map(id => ({ scope: 'news_category_topic' as const, id })),
    ]),
  ])
}

function uniqueTargets(targets: RssFeedPublicationTarget[]): RssFeedPublicationTarget[] {
  return [...new Map(targets.map(target => [JSON.stringify(target), target])).values()]
}
