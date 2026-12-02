import { write, type TransactionQuery } from '@data-stores/psql'
import { paginationMaxima } from '@services/pagination/config'
import { rssFeedItemsWorkMaxValues } from '@services/rss-feed-items/work-limits'
import { TOP_URLS_PER_HOSTNAME } from '@services/urls-hostnames/top-urls'
import { seedUuid, seedUuidAtTimestamp } from './common.mts'

export const TOP_URL_HOST_COUNT = paginationMaxima.max_limit
export const TOP_URL_BATCH = rssFeedItemsWorkMaxValues.sql_batch_size
export const TOP_URL_HOT_COUNT = TOP_URL_BATCH * 2
export const TOP_URL_OTHER_COUNT = TOP_URLS_PER_HOSTNAME * 2
export const TOP_URL_COUNT = TOP_URL_HOT_COUNT + (TOP_URL_HOST_COUNT - 1) * TOP_URL_OTHER_COUNT
export const TOP_URL_HOT = seedUuid(0, 'f2')
export const TOP_URL_MOVE_TARGET = seedUuid(1, 'f2')
export const TOP_URL_FEED = seedUuid(0, 'f4')
export const TOP_URL_TOPIC = seedUuid(0, 'f5')
export const TOP_URL_INSERT_ITEM = seedUuid(TOP_URL_COUNT, 'f3')
export const TOP_URL_EMPTY_HOST = seedUuid(TOP_URL_HOST_COUNT, 'f1')
const OLD_YEARS = [2001, 2002] as const
// A maximum-sized mutation batch selects one tenth of a populated monthly partition.
const OLD_PARTITION_ITEM_COUNT = TOP_URL_BATCH * 10
export const TOP_URL_PARTITION_COUNT = 1 + OLD_YEARS.length

export function topUrlHostId(index: number): string {
  return seedUuid(index, 'f1')
}

export function topUrlOldItemId(year: (typeof OLD_YEARS)[number], index: number): string {
  return seedUuidAtTimestamp(Date.UTC(year, 0, 1) + index * 60_000, index)
}

/** Commit the empty partitions before capture so their DDL locks are released. */
export async function createTopUrlRankingPartitions(): Promise<void> {
  for (const year of OLD_YEARS) {
    const child = `rss_feed_items__p_${year}_01`
    await write(`/* seedTopUrlRanking.partition */ CREATE TABLE IF NOT EXISTS ${child}
      PARTITION OF rss_feed_items FOR VALUES FROM ('${topUrlOldItemId(year, 0)}')
      TO ('${seedUuidAtTimestamp(Date.UTC(year, 1, 1), 0)}')`)
  }
}

/** All rows have real identity/FK and publication triggers; no URL cache field is written. */
export async function seedTopUrlRanking(transaction: TransactionQuery): Promise<void> {
  await transaction(
    `/* seedTopUrlRanking.hostnames */ INSERT INTO url_hostnames (id, hostname)
    SELECT ($1 || lpad(to_hex(i), 12, '0'))::uuid,
      'top-url-' || i || '.explain.test'
    FROM generate_series(0, $2) AS i ON CONFLICT (id) DO NOTHING`,
    [seedUuid(0, 'f1').slice(0, -12), TOP_URL_HOST_COUNT],
  )
  await transaction(
    `/* seedTopUrlRanking.urls */ INSERT INTO urls
    (id, url, hostname_id, pathname, search_params)
    SELECT ($1 || lpad(to_hex(i), 12, '0'))::uuid,
      'https://top-url-' || host_i || '.explain.test/' || i,
      ($2 || lpad(to_hex(host_i), 12, '0'))::uuid, '/' || i, '{}'::jsonb
    FROM generate_series(0, $3 - 1) AS i
    CROSS JOIN LATERAL (SELECT CASE WHEN i < $4 THEN 0
      ELSE 1 + (i - $4) / $5 END AS host_i) AS h
    ON CONFLICT (id) DO NOTHING`,
    [
      seedUuid(0, 'f2').slice(0, -12),
      seedUuid(0, 'f1').slice(0, -12),
      TOP_URL_COUNT,
      TOP_URL_HOT_COUNT,
      TOP_URL_OTHER_COUNT,
    ],
  )
  await seedTopUrlFeed(transaction)
  await seedTopUrlItems(transaction)
  await transaction(
    `/* seedTopUrlRanking.insertGuid */ INSERT INTO rss_feed_item_guids
    (id, url_hostname_id, guid) VALUES ($1, $2, 'top-url-insert-probe')
    ON CONFLICT (id) DO NOTHING`,
    [TOP_URL_INSERT_ITEM, topUrlHostId(0)],
  )
  await transaction(`/* seedTopUrlRanking.analyze */ ANALYZE url_hostnames, urls,
    rss_feed_item_guids, rss_feed_items`)
}

async function seedTopUrlFeed(transaction: TransactionQuery): Promise<void> {
  await transaction(
    `/* seedTopUrlRanking.topic */ INSERT INTO topics
    (id, name, slug, created_via, gemini_embedding_2_content_sha256)
    VALUES ($1, 'Top URL EXPLAIN feed', 'top-url-explain-feed', 'system',
      decode(repeat('d4', 32), 'hex')) ON CONFLICT (id) DO NOTHING`,
    [TOP_URL_TOPIC],
  )
  await transaction(
    `/* seedTopUrlRanking.feed */ INSERT INTO rss_feeds
    (id, rss_feed_url_id, topic_id, title, created_via)
    VALUES ($1, $2, $3, 'Top URL EXPLAIN feed', 'system')
    ON CONFLICT (id) DO NOTHING`,
    [TOP_URL_FEED, TOP_URL_MOVE_TARGET, TOP_URL_TOPIC],
  )
  await transaction(
    `/* seedTopUrlRanking.feedEnablement */ INSERT INTO rss_feed_setting_changes
    (change_type, rss_feed_id, is_enabled, reason)
    SELECT 'enablement', $1, TRUE, 'top URL EXPLAIN fixture'
    WHERE NOT EXISTS (SELECT 1 FROM rss_feed_setting_changes
      WHERE rss_feed_id = $1 AND change_type = 'enablement')`,
    [TOP_URL_FEED],
  )
}

async function seedTopUrlItems(transaction: TransactionQuery): Promise<void> {
  // An ordinary item on every URL gives realistic fallback and dense ranking ties.
  await transaction(
    `/* seedTopUrlRanking.currentGuids */ INSERT INTO rss_feed_item_guids
    (id, url_hostname_id, guid)
    SELECT ($1 || lpad(to_hex(i), 12, '0'))::uuid,
      ($2 || lpad(to_hex(CASE WHEN i < $4 THEN 0 ELSE 1 + (i - $4) / $5 END), 12, '0'))::uuid,
      'top-url-current-' || i
    FROM generate_series(0, $3 - 1) AS i ON CONFLICT (id) DO NOTHING`,
    [
      seedUuid(0, 'f3').slice(0, -12),
      seedUuid(0, 'f1').slice(0, -12),
      TOP_URL_COUNT,
      TOP_URL_HOT_COUNT,
      TOP_URL_OTHER_COUNT,
    ],
  )
  await transaction(
    `/* seedTopUrlRanking.currentItems */ INSERT INTO rss_feed_items
    (id, url_id, data, gemini_embedding_2_content_sha256)
    SELECT ($1 || lpad(to_hex(i), 12, '0'))::uuid,
      ($2 || lpad(to_hex(i), 12, '0'))::uuid,
      jsonb_build_object('title', 'Top URL ' || i,
        'isoDate', '2026-01-01T00:00:00Z'), decode(repeat('a1', 32), 'hex')
    FROM generate_series(0, $3 - 1) AS i ON CONFLICT (id) DO NOTHING`,
    [seedUuid(0, 'f3').slice(0, -12), seedUuid(0, 'f2').slice(0, -12), TOP_URL_COUNT],
  )
  for (const year of OLD_YEARS) {
    // UUIDv7 identity timestamps place each cohort in its owned monthly partition.
    const ids = Array.from({ length: OLD_PARTITION_ITEM_COUNT }, (_, index) =>
      topUrlOldItemId(year, index),
    )
    await transaction(
      `/* seedTopUrlRanking.oldGuids */ INSERT INTO rss_feed_item_guids
        (id, url_hostname_id, guid)
        SELECT id, $2, 'top-url-' || $3 || '-' || id::text
        FROM unnest($1::uuid[]) AS rows(id)
        ON CONFLICT (id) DO NOTHING`,
      [ids, topUrlHostId(0), year],
    )
    await transaction(
      `/* seedTopUrlRanking.oldItems */ INSERT INTO rss_feed_items
        (id, url_id, data, gemini_embedding_2_content_sha256)
        SELECT id, $2, jsonb_build_object('title', 'Old top URL item',
          'isoDate', $3::text), decode(repeat('b2', 32), 'hex')
        FROM unnest($1::uuid[]) AS rows(id) ON CONFLICT (id) DO NOTHING`,
      [ids, TOP_URL_HOT, `${year}-01-01T00:00:00Z`],
    )
  }
}

/** Drop empty fixture partitions and restore in-place estimates after the rows roll back. */
export async function dropTopUrlRankingPartitions(): Promise<void> {
  for (const year of OLD_YEARS) {
    const child = `rss_feed_items__p_${year}_01`
    await write(
      `/* cleanupTopUrlRanking.detach */ ALTER TABLE rss_feed_items DETACH PARTITION ${child}`,
    )
    await write(`/* cleanupTopUrlRanking.drop */ DROP TABLE ${child}`)
  }
  await write(`/* cleanupTopUrlRanking.analyze */ ANALYZE url_hostnames, urls,
    rss_feed_item_guids, rss_feed_items`)
}
