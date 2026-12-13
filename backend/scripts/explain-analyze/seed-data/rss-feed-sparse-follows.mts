import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import {
  FEED_URL_COUNT,
  ITEM_URL_POOL,
  RSS_FEED_SEED_COUNT,
  TOPIC_SEED_COUNT,
  seedUuid,
} from './common.mts'
import { RSS_FEED_WEEKLY_WORKLOAD_ITEM_COUNT } from './rss-feed-weekly-workload.mts'

const viewerIndex = 2_451
export const RSS_FEED_SPARSE_VIEWER_ID = seedUuid(viewerIndex, '01')
export const RSS_FEED_SPARSE_SHARED_MATCH_COUNT = 6
const firstMatch = RSS_FEED_WEEKLY_WORKLOAD_ITEM_COUNT - 500
export const RSS_FEED_SPARSE_VOTED_ITEM_GUID = `seed-week-dense-item-${firstMatch + RSS_FEED_SPARSE_SHARED_MATCH_COUNT}`

const sourceId = seedUuid(RSS_FEED_SEED_COUNT + 1, '08')
const feedTopicId = seedUuid(TOPIC_SEED_COUNT - 1, '04')
const followedTopicId = seedUuid(viewerIndex, '04')
const sourceUrlId = seedUuid(FEED_URL_COUNT + ITEM_URL_POOL - 1, '03')
const categoryText = 'sparse followed items'

export async function seedRssFeedSparseFollows(): Promise<void> {
  await using transaction = await beginTransaction()
  await transaction(
    `/* seedRssFeedSparseFollows.feed */
     INSERT INTO rss_feeds (id, rss_feed_url_id, topic_id, title, created_via)
     VALUES ($1, $2, $3, 'Sparse EXPLAIN source', 'system')
     ON CONFLICT DO NOTHING`,
    [sourceId, sourceUrlId, feedTopicId],
  )
  await transaction(
    `/* seedRssFeedSparseFollows.enable */
     INSERT INTO rss_feed_setting_changes (change_type, rss_feed_id, is_enabled, reason)
     SELECT 'enablement', id, TRUE, 'Sparse EXPLAIN scenario'
     FROM rss_feeds WHERE id = $1 AND NOT is_enabled`,
    [sourceId],
  )
  // The viewer already follows one source and one topic. Keep the shared follow table
  // cardinalities and redirect just this viewer's source follow to the quiet fixture.
  await transaction(
    `/* seedRssFeedSparseFollows.sourceFollow */
     WITH base_follow AS (
       DELETE FROM relation__user__follow__rss_feed WHERE subject_id = $1 AND object_id = $3
     )
     INSERT INTO relation__user__follow__rss_feed (subject_id, object_id, created_by_id)
     VALUES ($1, $2, $1)
     ON CONFLICT DO NOTHING`,
    [RSS_FEED_SPARSE_VIEWER_ID, sourceId, seedUuid(viewerIndex, '08')],
  )

  // Give both follows six of the same older items to exercise overlapping matches.
  const guids = Array.from(
    { length: RSS_FEED_SPARSE_SHARED_MATCH_COUNT },
    (_, index) => `seed-week-dense-item-${firstMatch + index}`,
  )
  await transaction(
    `/* seedRssFeedSparseFollows.sources */
     INSERT INTO rss_feed_item_sources (rss_feed_id, rss_feed_item_id, published_at)
     SELECT $1, item.id, item.published_at
     FROM rss_feed_item_guids guid
     JOIN rss_feed_items item ON item.id = guid.id
     WHERE guid.guid = ANY($2::text[])
     ON CONFLICT DO NOTHING`,
    [sourceId, guids],
  )
  await transaction(
    `/* seedRssFeedSparseFollows.categoryIdentity */
     INSERT INTO rss_category_identities (category_text) VALUES ($1)
     ON CONFLICT DO NOTHING`,
    [categoryText],
  )
  await transaction(
    `/* seedRssFeedSparseFollows.categories */
     INSERT INTO rss_feed_item_categories (rss_feed_item_id, category_identity_id, category_text, topic_id)
     SELECT source.rss_feed_item_id, identity.id, identity.category_text, $2
     FROM rss_feed_item_sources source
     JOIN rss_category_identities identity ON identity.category_text = $3
     WHERE source.rss_feed_id = $1
     ON CONFLICT DO NOTHING`,
    [sourceId, followedTopicId, categoryText],
  )
  // This item's only match is a positively voted relation to the followed topic.
  await transaction(
    `/* seedRssFeedSparseFollows.votedTopic */
     INSERT INTO relation__rss_feed_item__category__topic
       (subject_id, object_id, created_by_id, votes_score_up)
     SELECT id, $2, $3, 1
     FROM rss_feed_item_guids WHERE guid = $1
     ON CONFLICT DO NOTHING`,
    [RSS_FEED_SPARSE_VOTED_ITEM_GUID, followedTopicId, RSS_FEED_SPARSE_VIEWER_ID],
  )
  await transaction.commit()
}

export async function seedUnmatchedRssAliases(transaction: TransactionQuery): Promise<void> {
  await transaction(
    `/* seedUnmatchedRssAliases */
     INSERT INTO topic_aliases (topic_id, alias)
     SELECT $1, 'rss-unmatched-' || n FROM generate_series(1, 1001) n`,
    [followedTopicId],
  )
}

export async function seedAliasOnlyRssMatch(
  transaction: TransactionQuery,
  itemId: string,
): Promise<void> {
  // Replace both routes to a shared match only in the overflow transaction.
  const { rowCount } = await transaction(
    `/* seedAliasOnlyRssMatch */
     WITH removed_source AS (
       DELETE FROM rss_feed_item_sources WHERE rss_feed_item_id = $1 AND rss_feed_id = $2
       RETURNING rss_feed_item_id
     ), removed_category AS (
       DELETE FROM rss_feed_item_categories WHERE rss_feed_item_id = $1 AND topic_id = $3
       RETURNING rss_feed_item_id
     ), matched_alias AS (
       INSERT INTO topic_aliases (topic_id, alias) VALUES ($3, 'rss-overflow-match')
       RETURNING id
     )
     INSERT INTO relation__rss_feed_item__category__topic_alias
       (subject_id, object_id, created_by_id, votes_score_up)
     SELECT rss_feed_item_id, matched_alias.id, $4, 1
     FROM removed_source JOIN removed_category USING (rss_feed_item_id)
     CROSS JOIN matched_alias`,
    [itemId, sourceId, followedTopicId, RSS_FEED_SPARSE_VIEWER_ID],
  )
  if (rowCount !== 1) throw new Error('Alias overflow requires one shared source and topic match')
}

export const QUIET_TOPIC_VIEWER_ID = seedUuid(19_990, '01')
export const QUIET_TOPIC_COUNT = 120

export async function seedQuietTopicFollows(transaction: TransactionQuery): Promise<void> {
  // Each topic has a seeded alias. These IDs sit outside the weekly and sparse matches.
  const topicIds = Array.from({ length: QUIET_TOPIC_COUNT }, (_, i) => seedUuid(2_200 + i, '04'))
  await transaction(
    `/* seedQuietTopicFollows */
     INSERT INTO relation__user__follow__topic (subject_id, object_id, created_by_id)
     SELECT $1, topic_id, $1 FROM unnest($2::uuid[]) AS topics(topic_id)`,
    [QUIET_TOPIC_VIEWER_ID, topicIds],
  )
}

export async function seedTopicOnlyProxy(transaction: TransactionQuery): Promise<void> {
  const communityId = seedUuid(600_202, '14')
  const ownerId = seedUuid(0, '01')
  await transaction(
    `/* seedTopicOnlyProxy.community */
     INSERT INTO communities (id, name, slug, created_by_id, created_via, visibility)
     VALUES ($1, 'RSS Topic Only', 'rss-topic-only', $2, 'system', 'public')`,
    [communityId, ownerId],
  )
  await transaction(
    `/* seedTopicOnlyProxy.topic */
     INSERT INTO community_list_topics (community_id, topic_id, added_by_id)
     VALUES ($1, $2, $3)`,
    [communityId, followedTopicId, ownerId],
  )
  await transaction(
    `/* seedTopicOnlyProxy.follow */
     INSERT INTO relation__user__proxy_follow__community (subject_id, object_id)
     VALUES ($1, $2)`,
    [RSS_FEED_SPARSE_VIEWER_ID, communityId],
  )
}
