import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { registerRssCategoryIdentities } from '@services/rss-feed-items/category-identities'
import {
  deleteRssFeedCategories,
  getRssFeedCategories,
  upsertRssFeedCategories,
} from '@services/rss-feeds/categories'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import {
  rssWriteFeedCategoryCapacity,
  type RssWriteCapacityFixture,
} from './rss-write-capacity-fixture.mts'
import { withFixtureSavepoint } from './with-fixture-savepoint.mts'

export async function runRssFeedCategoryWriteScenario(
  fixture: RssWriteCapacityFixture,
  transaction: TransactionQuery,
) {
  const scenario = 'rss-feed-category-upsert-at-cap'
  const marker = 'upsertRssFeedCategories'
  const removeMarker = 'upsertRssFeedCategories:deleteRemoved'
  const categories = Array.from(
    { length: rssWriteFeedCategoryCapacity },
    (_, index) => `${fixture.prefix}f${String(index).padStart(2, '0')}`,
  )
  const mappedCategories = categories.filter((_, index) => index % 2 === 0)
  const mapped = new Set(mappedCategories)
  const obsolete = `${fixture.prefix}obsolete`
  const existing = [...categories.slice(0, categories.length / 2), obsolete]
  const beforeRemoval = [...categories, obsolete]
  await registerRssCategoryIdentities(beforeRemoval, transaction)
  await transaction(
    `/* seedRssWriteCapacityFeedCategoryAliases */
     INSERT INTO topic_aliases (alias, topic_id)
     SELECT alias, $2::uuid FROM unnest($1::text[]) AS input(alias)`,
    [mappedCategories, fixture.topicId],
  )
  await seedFeedCategoryBackground(transaction, categories)
  await restoreFeedCategoryBaseline(transaction, fixture.feedId, existing)
  const otherFeedId = seedUuid(0, '08')
  const unrelated = await getRssFeedCategories(otherFeedId, { query: transaction })
  assert.ok(unrelated.some(row => row.category_text === categories[0]))

  registerScenarioContract(scenario, {
    allowEmptyResult: true,
    expectations: [
      { kind: 'maxInputRows', nodeType: 'Sort', max: categories.length, captureIndex: 0 },
      { kind: 'maxInputRows', nodeType: 'Function Scan', max: categories.length, captureIndex: 0 },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_categories',
        max: beforeRemoval.length,
        captureIndex: 1,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_category_identities',
        max: beforeRemoval.length,
        captureIndex: 1,
      },
    ],
  })
  await runAndCapture(
    scenario,
    () =>
      withFixtureSavepoint(transaction, async () => {
        await upsertRssFeedCategories(fixture.feedId, categories, { query: transaction })
        assert.deepEqual(
          await getRssFeedCategories(fixture.feedId, { query: transaction }),
          categories.map(category_text => ({
            category_text,
            topic_id: mapped.has(category_text) ? fixture.topicId : null,
          })),
        )
        assert.deepEqual(await getRssFeedCategories(otherFeedId, { query: transaction }), unrelated)
      }),
    undefined,
    [marker, removeMarker],
    {
      transaction,
      exactCapturedNames: [
        'registerRssCategoryIdentities',
        'resolveRssFeedCategoryTopics',
        'upsertRssFeedCategories:lockFeed',
        'upsertRssFeedCategories:lockExisting',
        'resolveRssFeedCategoryTopics',
        marker,
        removeMarker,
        'getRssFeedCategories',
        'getRssFeedCategories',
      ],
      beforeExplain: ({ text }) =>
        restoreFeedCategoryBaseline(
          transaction,
          fixture.feedId,
          text.startsWith(`/* ${removeMarker} */`) ? beforeRemoval : existing,
        ),
    },
  )
  await captureFeedCategoryReadAndDelete(transaction, fixture, categories, mapped)
}

async function captureFeedCategoryReadAndDelete(
  transaction: TransactionQuery,
  fixture: RssWriteCapacityFixture,
  categories: string[],
  mapped: ReadonlySet<string>,
): Promise<void> {
  await upsertRssFeedCategories(fixture.feedId, categories, { query: transaction })
  const expected = categories.map(category_text => ({
    category_text,
    topic_id: mapped.has(category_text) ? fixture.topicId : null,
  }))
  const readScenario = 'rss-feed-category-read-at-cap'
  registerScenarioContract(readScenario, { expectations: [] })
  await runAndCapture(
    readScenario,
    async () =>
      assert.deepEqual(
        await getRssFeedCategories(fixture.feedId, { query: transaction }),
        expected,
      ),
    undefined,
    'getRssFeedCategories',
    { transaction },
  )
  const otherFeedId = seedUuid(0, '08')
  const unrelated = await getRssFeedCategories(otherFeedId, { query: transaction })
  assert.ok(unrelated.some(row => row.category_text === categories[0]))
  const deleteScenario = 'rss-feed-category-delete-at-cap'
  registerScenarioContract(deleteScenario, { allowEmptyResult: true, expectations: [] })
  await runAndCapture(
    deleteScenario,
    () =>
      withFixtureSavepoint(transaction, async () => {
        await deleteRssFeedCategories(fixture.feedId, { query: transaction })
        assert.deepEqual(await getRssFeedCategories(fixture.feedId, { query: transaction }), [])
        assert.deepEqual(await getRssFeedCategories(otherFeedId, { query: transaction }), unrelated)
      }),
    undefined,
    'deleteRssFeedCategories',
    { transaction },
  )
}

// Each measured statement needs the fixture rows from its point in the upsert.
async function restoreFeedCategoryBaseline(
  transaction: TransactionQuery,
  feedId: string,
  existing: string[],
) {
  await transaction(
    '/* clearRssWriteCapacityFeedCategories */ DELETE FROM rss_feed_categories WHERE rss_feed_id = $1',
    [feedId],
  )
  await transaction(
    `/* restoreRssWriteCapacityFeedCategories */
     INSERT INTO rss_feed_categories (rss_feed_id, category_identity_id)
     SELECT $1, id FROM rss_category_identities WHERE category_text = ANY($2::text[])`,
    [feedId, existing],
  )
}

// These unrelated pairs use the same category labels on 100 other feeds.
async function seedFeedCategoryBackground(
  transaction: TransactionQuery,
  categories: string[],
): Promise<void> {
  const feedIds = Array.from({ length: 100 }, (_, index) => seedUuid(index, '08'))
  const result = await transaction(
    `/* seedRssWriteCapacityFeedCategoryBackground */
     INSERT INTO rss_feed_categories (rss_feed_id, category_identity_id)
     SELECT feed.id, identity.id
     FROM rss_feeds feed
     CROSS JOIN rss_category_identities identity
     WHERE feed.id = ANY($1::uuid[]) AND identity.category_text = ANY($2::text[])`,
    [feedIds, categories],
  )
  assert.equal(result.rowCount, feedIds.length * categories.length)
}
