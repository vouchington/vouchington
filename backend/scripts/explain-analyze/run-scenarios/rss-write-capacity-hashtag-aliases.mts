import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import {
  insertMissingHashtagAliases,
  readCategoryDataWithAliases,
} from '@services/rss-feed-items/category-data'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { withFixtureSavepoint } from './with-fixture-savepoint.mts'

export async function runRssItemHashtagAliasWrite(
  transaction: TransactionQuery,
  categories: Array<{ rss_feed_item_id: string; category: string; hashtag_alias: string }>,
) {
  const scenario = 'rss-item-category-hashtag-aliases-at-cap'
  const marker = 'insertMissingHashtagAliases'
  const aliases = categories.map(row => row.hashtag_alias)
  const half = aliases.length / 2
  await insertMissingHashtagAliases(aliases.slice(0, half), { query: transaction })
  const existing = await readAliases(transaction, aliases.slice(0, half))
  const baseline = new Map(existing.map(row => [row.alias, row.id]))
  assert.equal(baseline.size, half)
  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'maxInputRows', nodeType: 'Sort', max: half },
      { kind: 'maxInputRows', nodeType: 'Function Scan', max: half },
    ],
  })
  await runAndCapture(
    scenario,
    () =>
      withFixtureSavepoint(transaction, async () => {
        const categoryData = await readCategoryDataWithAliases(categories, transaction)
        const rows = await readAliases(transaction, aliases)
        assert.deepEqual(rows.map(row => row.alias).toSorted(), aliases.toSorted())
        assert.ok(rows.every(row => !baseline.has(row.alias) || baseline.get(row.alias) === row.id))
        const ids = new Map(rows.map(row => [row.alias, row.id]))
        assert.equal(categoryData.length, aliases.length)
        assert.ok(categoryData.every(row => row.new_topic_alias_id === ids.get(row.hashtag_alias!)))
      }),
    undefined,
    marker,
    {
      exactCapturedNames: ['upsertRssFeedItemCategories', marker, 'checkRssWriteCapacityAliases'],
      transaction,
    },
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
