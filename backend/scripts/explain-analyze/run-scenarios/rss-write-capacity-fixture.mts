import { randomUUID } from 'node:crypto'
import type { TransactionQuery } from '@data-stores/psql'
import {
  RSS_FEED_FETCH_MAX_ITEMS,
  RSS_FEED_ITEM_MAX_CATEGORIES,
} from '@services/rss-feed-items/processing-limits'
import { rssFeedItemsWorkMaxValues } from '@services/rss-feed-items/work-limits'
import { rssFeedsWorkMaxValues } from '@services/rss-feeds/work-limits'
import { contentHash, seedUuid } from '../seed-data/common.mts'

// The crawler is the only writer caller. Its 500-item and 20-category parser caps bind
// before the configurable 2,500-item SQL and 5,000-category feed SQL chunk ceilings.
export const rssWriteItemCapacity = Math.min(
  RSS_FEED_FETCH_MAX_ITEMS,
  rssFeedItemsWorkMaxValues.sql_batch_size,
)
export const rssWriteItemCategoryCapacity = Math.min(
  RSS_FEED_FETCH_MAX_ITEMS * RSS_FEED_ITEM_MAX_CATEGORIES,
  rssFeedItemsWorkMaxValues.category_sql_batch_size,
)
export const rssWriteFeedCategoryCapacity = Math.min(
  rssFeedsWorkMaxValues.podcast_max_categories,
  rssFeedsWorkMaxValues.category_sql_batch_size,
)

export async function seedRssWriteCapacity(query: TransactionQuery) {
  const prefix = `explainrss${randomUUID().replaceAll('-', '')}`
  const hostnameId = seedUuid(0, '02')
  const topicId = seedUuid(0, '04')
  const hostname = 'seed-host-0.example.com'
  const pathname = `/${prefix}/feed.xml`
  const { rows: urls } = await query<{ id: string }>(
    `/* seedRssWriteCapacityUrl */
     INSERT INTO urls (hostname_id, url, pathname, search_params)
     VALUES ($1, $2, $3, '{}'::jsonb) RETURNING id`,
    [hostnameId, `https://${hostname}${pathname}`, pathname],
  )
  const urlId = urls[0]!.id
  const { rows: topics } = await query<{ id: string }>(
    `/* seedRssWriteCapacityTopic */
     INSERT INTO topics (name, slug, gemini_embedding_2_content_sha256, created_via)
     VALUES ($1, $1, $2, 'system') RETURNING id`,
    [prefix, contentHash(prefix)],
  )
  const feedTopicId = topics[0]!.id
  const { rows: feeds } = await query<{ id: string }>(
    `/* seedRssWriteCapacityFeed */
     INSERT INTO rss_feeds (rss_feed_url_id, topic_id, created_via)
     VALUES ($1, $2, 'system') RETURNING id`,
    [urlId, feedTopicId],
  )
  const feedId = feeds[0]!.id
  const { rows: itemRows } = await query<{ id: string }>(
    `/* seedRssWriteCapacityItems */
     WITH identities AS (
       INSERT INTO rss_feed_item_guids (url_hostname_id, guid)
       SELECT $1::uuid, $2::text || '-item-' || ordinal
       FROM generate_series(1, $3::int) AS input(ordinal)
       RETURNING id
     )
     INSERT INTO rss_feed_items (id, url_id, data, gemini_embedding_2_content_sha256)
     SELECT id, $4::uuid, jsonb_build_object('title', 'Explain RSS write item'),
       $5::bytea
     FROM identities
     RETURNING id`,
    [hostnameId, prefix, rssWriteItemCapacity, urlId, contentHash(`${prefix} items`)],
  )

  const itemIds = itemRows.map(row => row.id).toSorted()
  return { prefix, hostnameId, topicId, urlId, feedId, feedTopicId, itemIds }
}

export type RssWriteCapacityFixture = Awaited<ReturnType<typeof seedRssWriteCapacity>>
