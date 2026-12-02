import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import {
  insertMissingCategories,
  insertMissingHashtagAliases,
  updateMatchedCategories,
} from '@services/rss-feed-items/categories-chunks'
import { registerRssCategoryIdentities } from '@services/rss-feed-items/category-identities'
import { RSS_FEED_ITEM_MAX_CATEGORIES } from '@services/rss-feed-items/processing-limits'
import { rssFeedItemsWorkConfig } from '@services/rss-feed-items/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  rssWriteItemCategoryCapacity,
  type RssWriteCapacityFixture,
} from './rss-write-capacity-fixture.mts'
import { withFixtureSavepoint } from './with-fixture-savepoint.mts'

type ItemCategory = { rss_feed_item_id: string; category: string; hashtag_alias: string }

export async function runRssItemCategoryWriteScenarios(
  fixture: RssWriteCapacityFixture,
  transaction: TransactionQuery,
): Promise<void> {
  const rows = fixture.itemIds.flatMap((id, itemIndex) =>
    Array.from({ length: RSS_FEED_ITEM_MAX_CATEGORIES }, (_, categoryIndex) => {
      const alias = `${fixture.prefix}h${itemIndex}c${categoryIndex}`
      return { rss_feed_item_id: id, category: `#${alias}`, hashtag_alias: alias }
    }),
  )
  assert.equal(rows.length, rssWriteItemCategoryCapacity)
  const half = rows.length / 2
  const aliases = rows.map(row => row.hashtag_alias)
  await runHashtagWrite(transaction, aliases)
  // The measured insert follows the registration statement even when replayed by itself.
  await registerRssCategoryIdentities(
    rows.map(row => row.category),
    transaction,
  )

  const restore = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
    category_sql_batch_size: rssWriteItemCategoryCapacity,
  })
  const unmapped = rows.map(row => ({ ...row, hashtag_alias: null, topicId: null }))
  try {
    await insertCategoryBaseline(transaction, unmapped.slice(0, half))
    await runCategoryInsert(transaction, fixture, rows)
    await insertCategoryBaseline(transaction, unmapped.slice(half))
    await runCategoryUpdate(transaction, fixture, rows)
  } finally {
    restore()
  }
}

async function runHashtagWrite(transaction: TransactionQuery, aliases: string[]) {
  const scenario = 'rss-item-category-hashtag-aliases-at-cap'
  const marker = 'insertMissingHashtagAliases'
  const half = aliases.length / 2
  await insertMissingHashtagAliases(aliases.slice(0, half), { query: transaction })
  const existing = await readAliases(transaction, aliases.slice(0, half))
  const baseline = new Map(existing.map(row => [row.alias, row.id]))
  assert.equal(baseline.size, half)
  registerScenarioContract(scenario, {
    allowEmptyResult: true,
    expectations: [
      { kind: 'maxInputRows', nodeType: 'Sort', max: aliases.length },
      { kind: 'maxInputRows', nodeType: 'Function Scan', max: aliases.length },
    ],
  })
  await runAndCapture(
    scenario,
    () =>
      withFixtureSavepoint(transaction, async () => {
        await insertMissingHashtagAliases(aliases, { query: transaction })
        const rows = await readAliases(transaction, aliases)
        assert.deepEqual(rows.map(row => row.alias).toSorted(), aliases.toSorted())
        assert.ok(rows.every(row => !baseline.has(row.alias) || baseline.get(row.alias) === row.id))
      }),
    undefined,
    marker,
    { exactCapturedNames: [marker, 'checkRssWriteCapacityAliases'], transaction },
  )
  // Item-category inserts must resolve every hashtag alias used below.
  await insertMissingHashtagAliases(aliases.slice(half), { query: transaction })
}

async function readAliases(transaction: TransactionQuery, aliases: string[]) {
  const { rows } = await transaction<{ id: string; alias: string }>(
    '/* checkRssWriteCapacityAliases */ SELECT id, alias FROM topic_aliases WHERE alias = ANY($1::text[])',
    [aliases],
  )
  return rows
}

async function insertCategoryBaseline(
  transaction: TransactionQuery,
  rows: Parameters<typeof insertMissingCategories>[0],
) {
  const inserted = await insertMissingCategories(rows, transaction)
  assert.equal(inserted.length, rows.length)
}

async function runCategoryInsert(
  transaction: TransactionQuery,
  fixture: RssWriteCapacityFixture,
  rows: ItemCategory[],
) {
  const scenario = 'rss-item-category-insert-at-cap'
  const marker = 'insertMissingCategories'
  const verify = 'checkRssWriteCapacityCategoryInsert'
  const half = rows.length / 2
  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'noSeqScan', relation: 'rss_category_identities' },
      { kind: 'noSeqScan', relation: 'topic_aliases' },
      { kind: 'maxProcessedRows', relation: 'rss_category_identities', max: rows.length },
      { kind: 'maxProcessedRows', relation: 'topic_aliases', max: rows.length },
      { kind: 'maxProcessedRows', relation: 'rss_feed_item_categories', max: half },
      { kind: 'maxInputRows', nodeType: 'Function Scan', max: rows.length },
    ],
  })
  await runAndCapture(
    scenario,
    () =>
      withFixtureSavepoint(transaction, async () => {
        const inserted = await insertMissingCategories(
          rows.map(row => ({ ...row, topicId: fixture.topicId })),
          transaction,
        )
        const insertedIds = inserted.map(row => row.rss_feed_item_id).toSorted()
        const expectedIds = rows.slice(half).map(row => row.rss_feed_item_id)
        assert.deepEqual(insertedIds, expectedIds.toSorted())
        assert.ok(
          inserted.every(row => row.topic_id === fixture.topicId && row.topic_alias_id !== null),
        )
        const { rows: counts } = await transaction<{ kept_unmapped: number; mapped: number }>(
          `/* checkRssWriteCapacityCategoryInsert */
         SELECT
           COUNT(*) FILTER (WHERE rss_feed_item_id = ANY($1::uuid[]) AND topic_id IS NULL AND topic_alias_id IS NULL)::int AS kept_unmapped,
           COUNT(*) FILTER (WHERE rss_feed_item_id = ANY($2::uuid[]) AND topic_id = $3::uuid AND topic_alias_id IS NOT NULL)::int AS mapped
         FROM rss_feed_item_categories
         WHERE rss_feed_item_id = ANY($1::uuid[]) OR rss_feed_item_id = ANY($2::uuid[])`,
          [
            fixture.itemIds.slice(0, fixture.itemIds.length / 2),
            fixture.itemIds.slice(fixture.itemIds.length / 2),
            fixture.topicId,
          ],
        )
        assert.deepEqual(counts, [{ kept_unmapped: half, mapped: half }])
      }),
    undefined,
    marker,
    {
      transaction,
      exactCapturedNames: ['registerRssCategoryIdentities', marker, verify],
    },
  )
}

async function runCategoryUpdate(
  transaction: TransactionQuery,
  fixture: RssWriteCapacityFixture,
  rows: ItemCategory[],
) {
  const scenario = 'rss-item-category-update-at-cap'
  const marker = 'updateMatchedCategories'
  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'noSeqScan', relation: 'rss_category_identities' },
      { kind: 'noSeqScan', relation: 'rss_feed_item_categories' },
      { kind: 'maxProcessedRows', relation: 'rss_category_identities', max: rows.length },
      // One candidate lookup, one target lookup, and one returned update per pair.
      { kind: 'maxProcessedRows', relation: 'rss_feed_item_categories', max: rows.length * 3 },
      { kind: 'maxInputRows', nodeType: 'Function Scan', max: rows.length * 3 },
    ],
  })
  await runAndCapture(
    scenario,
    () =>
      withFixtureSavepoint(transaction, async () => {
        const updated = await updateMatchedCategories(
          rows.map(row => ({ ...row, topicId: fixture.topicId })),
          transaction,
        )
        assert.deepEqual(
          updated.map(row => row.rss_feed_item_id).toSorted(),
          rows.map(row => row.rss_feed_item_id).toSorted(),
        )
        assert.ok(
          updated.every(row => row.previous_topic_id === null && row.topic_id === fixture.topicId),
        )
      }),
    undefined,
    marker,
    { exactCapturedNames: [marker], transaction },
  )
}
