import assert from 'node:assert/strict'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getTopUrlsByHostnameIds, TOP_URLS_PER_HOSTNAME } from '@services/urls-hostnames/top-urls'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  createTopUrlRankingPartitions,
  dropTopUrlRankingPartitions,
  seedTopUrlRanking,
  TOP_URL_EMPTY_HOST,
  TOP_URL_HOT,
  TOP_URL_HOST_COUNT,
  TOP_URL_PARTITION_COUNT,
  topUrlHostId,
} from '../seed-data/top-url-ranking.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'
import { captureTopUrlWrites } from './top-url-ranking-trigger-writes.mts'
import { captureTopUrlInsertBatch } from './top-url-ranking-insert-batch.mts'

export async function runTopUrlRankingScenarios(): Promise<void> {
  await createTopUrlRankingPartitions()
  try {
    await using transaction = await beginTransaction()
    await seedTopUrlRanking(transaction)
    await captureTopUrlReads(transaction)
    await captureTopUrlWrites(transaction)
    await captureTopUrlInsertBatch(transaction)
  } finally {
    await dropTopUrlRankingPartitions()
  }
}

async function captureTopUrlReads(transaction: TransactionQuery): Promise<void> {
  const hostnameIds = Array.from({ length: TOP_URL_HOST_COUNT }, (_, index) => topUrlHostId(index))
  const itemIndexNames = (
    await transaction<{ index_name: string }>(
      `/* topUrlRanking.partitionIndexes */ SELECT child.relname AS index_name
     FROM pg_inherits inheritance
     JOIN pg_class child ON child.oid = inheritance.inhrelid
     JOIN pg_class parent ON parent.oid = inheritance.inhparent
     JOIN pg_index mapping ON mapping.indexrelid = child.oid
     JOIN pg_class item_partition ON item_partition.oid = mapping.indrelid
     WHERE parent.relname = $1 AND item_partition.relname = ANY($2::text[])
     ORDER BY item_partition.relname`,
      [
        'idx_rss_feed_items__url_id__published_at',
        ['rss_feed_items_default', 'rss_feed_items__p_2001_01', 'rss_feed_items__p_2002_01'],
      ],
    )
  ).rows.map(row => row.index_name)
  assert.equal(itemIndexNames.length, TOP_URL_PARTITION_COUNT)
  registerScenarioContract('top-urls-by-hostname-ids', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_urls__hostname_feed_rank_latest_published_id'] },
      {
        kind: 'maxProcessedRows',
        relation: 'urls',
        max: hostnameIds.length * TOP_URLS_PER_HOSTNAME,
      },
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 0 },
      { kind: 'maxProcessedRows', relation: 'rss_feeds', max: 0 },
    ],
  })
  await runAndCapture(
    'top-urls-by-hostname-ids',
    async () => {
      const result = await getTopUrlsByHostnameIds(hostnameIds, { query: transaction })
      assert.equal(Object.keys(result).length, hostnameIds.length)
      assert.equal(
        Object.values(result).reduce((sum, rows) => sum + rows.length, 0),
        hostnameIds.length * TOP_URLS_PER_HOSTNAME,
      )
    },
    undefined,
    undefined,
    { transaction },
  )
  registerScenarioContract('top-urls-empty-hostname', {
    allowEmptyResult: true,
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_urls__hostname_feed_rank_latest_published_id'] },
      { kind: 'maxProcessedRows', relation: 'urls', max: 0 },
    ],
  })
  await runAndCapture(
    'top-urls-empty-hostname',
    async () => {
      assert.deepEqual(
        await getTopUrlsByHostnameIds([TOP_URL_EMPTY_HOST], { query: transaction }),
        {},
      )
    },
    undefined,
    undefined,
    { transaction },
  )
  registerScenarioContract('top-url-latest-heavy', {
    crossPartition: {
      rss_feed_items:
        'One ordered URL maximum probe spans the default and two fixture-owned historical item partitions.',
    },
    expectations: [
      { kind: 'usesIndexes', indexes: itemIndexNames },
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: TOP_URL_PARTITION_COUNT },
    ],
  })
  await runAndCapture(
    'top-url-latest-heavy',
    async () => {
      const result = await transaction<{ published_at: Date }>(
        `/* topUrlRanking.latest */ SELECT published_at
       FROM fn_url_latest_rss_feed_item_published_at($1)`,
        [TOP_URL_HOT],
      )
      assert.equal(result.rows.length, 1)
      assert.ok(result.rows[0]?.published_at)
    },
    undefined,
    undefined,
    { transaction },
  )
  registerScenarioContract('top-url-latest-empty', {
    allowEmptyResult: true,
    crossPartition: {
      rss_feed_items:
        'The missing URL probe checks all three item partitions through their URL indexes.',
    },
    expectations: [{ kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 0 }],
  })
  await runAndCapture(
    'top-url-latest-empty',
    async () => {
      const result = await transaction(
        `/* topUrlRanking.empty */ SELECT published_at
      FROM fn_url_latest_rss_feed_item_published_at($1)`,
        [seedUuidAtTimestamp(Date.UTC(2003, 0, 1), 0)],
      )
      assert.equal(result.rows.length, 0)
    },
    undefined,
    undefined,
    { transaction },
  )
}
