import {
  getTestRssFeedItemCategories,
  setTestRssFeedItemCategoryTopicId,
} from '@voucha/test-helpers/entities/rss-feed-item-categories'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { rssFeedItemsWorkConfig } from '@services/rss-feed-items/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { it, expect, beforeEach, describe } from 'vitest'
import { upsertRssFeedItemCategories } from '../categories.mts'
import { buildRssFeedItemCategorySqlBatches } from '../category-batches.mts'
import {
  backfillTopicCategoryMappingsForTest as backfillCategoriesForTopicAliases,
  readAliasBackfillRawPageForTest,
  beginTransaction,
  createTestTopic,
  getTestPostgresBackendProcessId,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers'
import { backfillCategoriesForTopicAliases as backfillRawCategoryPage } from '../backfill-categories-for-topic-aliases.mts'
import { processReconcileTopicAliasCategoryMappings } from '../../rss-feeds/reconcile-topic-alias-category-mappings.mts'
import { upsertRssFeedItems } from '../upsert.mts'
import { v4 as uuid } from 'uuid'
import { createTopicAliases } from '@services/topics/aliases'
import { RSS_FEED_ITEM_MAX_CATEGORIES } from '../processing-limits.mts'

describe('categories limits', () => {
  let testRssFeedId: string
  let testRssFeedItemId: string

  beforeEach(async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTestTopic({
      name: `Category Limit Topic ${random}`,
      slug: `category-limit-topic-${random}`,
      hostname: `category-limits-${random}.example.com`,
    })
    const feed = await insertTestRssFeedDirect({
      rssFeedUrl: `https://category-limits-${random}.example.com/feed-${random}.xml`,
      topicId: topic.id,
      title: `Category Limit Feed ${random}`,
    })
    testRssFeedId = feed.id
    const items = await upsertRssFeedItems(testRssFeedId, [
      {
        link: `https://test-${uuid()}.example.com/item1`,
        guid: `test-item-${uuid()}`,
        title: 'Test Item',
      },
    ])
    testRssFeedItemId = items[0]!.id
  })
  it('does not mutate categories when a category list or batch is empty', async () => {
    await upsertRssFeedItemCategories([{ rss_feed_item_id: testRssFeedItemId, categories: [] }])
    await expect(getTestRssFeedItemCategories(testRssFeedItemId)).resolves.toEqual([])

    await upsertRssFeedItemCategories([
      { rss_feed_item_id: testRssFeedItemId, categories: [`keep-${uuid()}`] },
    ])
    const before = await getTestRssFeedItemCategories(testRssFeedItemId)
    expect(before).toHaveLength(1)
    await upsertRssFeedItemCategories([])
    await expect(getTestRssFeedItemCategories(testRssFeedItemId)).resolves.toEqual(before)
  })
  it('upsertRssFeedItemCategories caps categories per item after normalization', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    await upsertRssFeedItemCategories([
      {
        rss_feed_item_id: testRssFeedItemId,
        categories: [
          ' Travel ',
          'travel',
          ...Array.from(
            { length: RSS_FEED_ITEM_MAX_CATEGORIES + 1 },
            (_, index) => `zzzz-category-cap-${random}-${index}`,
          ),
        ],
      },
    ])

    const allCategories = await getTestRssFeedItemCategories(testRssFeedItemId)
    const cappedCategories = allCategories.filter(
      category =>
        category.category_text.startsWith(`zzzz-category-cap-${random}-`) ||
        category.category_text === 'Travel',
    )
    expect(cappedCategories).toHaveLength(RSS_FEED_ITEM_MAX_CATEGORIES)
    expect(cappedCategories.filter(category => category.category_text === 'Travel')).toHaveLength(1)
  })

  it('upsertRssFeedItemCategories writes category pairs across SQL chunks', async () => {
    const restoreBatchSize = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      category_sql_batch_size: 2,
    })
    try {
      const random = Math.random().toString(36).slice(2, 15)
      const itemCount = 2
      const categoriesPerItem = 2
      const items = await upsertRssFeedItems(
        testRssFeedId,
        Array.from({ length: itemCount }, (_, index) => ({
          link: `https://test-${uuid()}.example.com/chunked-categories-${index}`,
          guid: `zzzz-chunked-category-item-${uuid()}`,
          title: `Chunked Category Item ${index}`,
        })),
      )

      await upsertRssFeedItemCategories(
        items.map((item, itemIndex) => ({
          rss_feed_item_id: item.id,
          categories: Array.from(
            { length: categoriesPerItem },
            (_, categoryIndex) => `zzzz-chunked-${random}-${itemIndex}-${categoryIndex}`,
          ),
        })),
      )

      const firstCategories = await getTestRssFeedItemCategories(items[0]!.id)
      const lastCategories = await getTestRssFeedItemCategories(items.at(-1)!.id)
      expect(
        firstCategories.filter(category =>
          category.category_text.startsWith(`zzzz-chunked-${random}-0-`),
        ),
      ).toHaveLength(categoriesPerItem)
      expect(
        lastCategories.filter(category =>
          category.category_text.startsWith(`zzzz-chunked-${random}-${itemCount - 1}-`),
        ),
      ).toHaveLength(categoriesPerItem)
    } finally {
      restoreBatchSize()
    }
  })

  it('upsertRssFeedItemCategories updates matched categories across SQL chunks', async () => {
    const restoreBatchSize = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      category_sql_batch_size: 2,
    })
    try {
      const random = Math.random().toString(36).slice(2, 15)
      const itemCount = 2
      const categoriesPerItem = 3
      const items = await upsertRssFeedItems(
        testRssFeedId,
        Array.from({ length: itemCount }, (_, index) => ({
          link: `https://test-${uuid()}.example.com/update-categories-${index}`,
          guid: `zzzz-update-category-item-${uuid()}`,
          title: `Update Category Item ${index}`,
        })),
      )
      const categoryInputs = items.map((item, itemIndex) => ({
        rss_feed_item_id: item.id,
        categories: Array.from(
          { length: categoriesPerItem },
          (_, categoryIndex) => `zzzz-update-${random}-${itemIndex}-${categoryIndex}`,
        ),
      }))
      await upsertRssFeedItemCategories(categoryInputs)

      const topic = await createTestTopic({
        name: `Update Limit Topic ${random}`,
        slug: `update-limit-topic-${random}`,
        hostname: `update-limit-${random}.example.com`,
      })
      const aliases = categoryInputs.flatMap(input => input.categories)
      await createTopicAliases(topic.id, aliases)
      await upsertRssFeedItemCategories(categoryInputs)

      const categories = await Promise.all(items.map(item => getTestRssFeedItemCategories(item.id)))
      expect(categories.flat().map(category => category.topic_id)).toEqual(
        Array.from({ length: aliases.length }, () => topic.id),
      )
    } finally {
      restoreBatchSize()
    }
  })

  it('caps alias backfill and resumes from the remaining mismatched rows', async () => {
    const restoreBatchSize = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      category_backfill_batch_size: 2,
    })
    try {
      const random = Math.random().toString(36).slice(2, 15)
      const alias = `zzzz-scale-alias-${random}`
      const items = await upsertRssFeedItems(
        testRssFeedId,
        Array.from({ length: 3 }, (_, index) => ({
          link: `https://test-${uuid()}.example.com/alias-backfill-${index}`,
          guid: `zzzz-alias-backfill-${uuid()}`,
          title: `Alias Backfill Item ${index}`,
        })),
      )
      await upsertRssFeedItemCategories(
        items.map(item => ({ rss_feed_item_id: item.id, categories: [alias] })),
      )
      const topic = await createTestTopic({
        name: `Alias Backfill Topic ${random}`,
        slug: `alias-backfill-topic-${random}`,
        hostname: `alias-backfill-${random}.example.com`,
      })
      const [linkedAlias] = await createTopicAliases(topic.id, [alias])
      const result = await processReconcileTopicAliasCategoryMappings(1, [linkedAlias!.id])
      expect(result).toMatchObject({ updated: 2, hasMore: true })
      await expect(
        processReconcileTopicAliasCategoryMappings(1, [linkedAlias!.id]),
      ).resolves.toMatchObject({ updated: 1, hasMore: true })
      await backfillCategoriesForTopicAliases(topic.id)
      await expect(getTestRssFeedItemCategories(items[0]!.id)).resolves.toEqual([
        expect.objectContaining({ category_text: alias, topic_id: topic.id }),
      ])
      await expect(getTestRssFeedItemCategories(items.at(-1)!.id)).resolves.toEqual([
        expect.objectContaining({ category_text: alias, topic_id: topic.id }),
      ])
    } finally {
      restoreBatchSize()
    }
  })
  it('backfills a matching category after a concurrent write preserves its mapping', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const alias = `zzzz-locked-alias-${random}`
    const [item] = await upsertRssFeedItems(testRssFeedId, [
      {
        link: `https://test-${uuid()}.example.com/locked-alias-backfill`,
        guid: `zzzz-locked-alias-backfill-${uuid()}`,
        title: 'Locked Alias Backfill Item',
      },
    ])
    await upsertRssFeedItemCategories([{ rss_feed_item_id: item!.id, categories: [alias] }])
    const topic = await createTestTopic({
      name: `Locked Alias Backfill Topic ${random}`,
      slug: `locked-alias-backfill-topic-${random}`,
      hostname: `locked-alias-backfill-${random}.example.com`,
    })
    const [linkedAlias] = await createTopicAliases(topic.id, [alias])
    const rawPage = await readAliasBackfillRawPageForTest(linkedAlias!.id, alias)
    const ready = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const holderProcessId = Promise.withResolvers<number>()
    async function holdMatchingCategory(): Promise<void> {
      await using query = await beginTransaction()
      holderProcessId.resolve(await getTestPostgresBackendProcessId(query))
      await setTestRssFeedItemCategoryTopicId(item!.id, alias, null, query)
      ready.resolve()
      await release.promise
      await query.commit()
    }
    const holder = holdMatchingCategory()
    await ready.promise

    await withTestOwnedPostgresWait(
      {
        holderProcessId: await holderProcessId.promise,
        pool: 'write',
        lock: { kind: 'transaction' },
        queryMarker: 'backfillCategoriesForTopicAliases',
        releaseHolder: async () => {
          release.resolve()
          await holder
        },
      },
      async waitForLock => {
        const backfill = backfillRawCategoryPage(topic.id, rawPage)
        await waitForLock(backfill)
        await expect(getTestRssFeedItemCategories(item!.id)).resolves.toEqual([
          expect.objectContaining({ category_text: alias, topic_id: null }),
        ])
        release.resolve()
        await holder
        await expect(backfill).resolves.toEqual({ updated: 1, hasMore: false })
      },
    )
    await expect(getTestRssFeedItemCategories(item!.id)).resolves.toEqual([
      expect.objectContaining({ category_text: alias, topic_id: topic.id }),
    ])
  })
})

describe('buildRssFeedItemCategorySqlBatches', () => {
  it('splits three normalized pairs across a batch size of two', () => {
    const restoreBatchSize = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      category_sql_batch_size: 2,
    })
    try {
      const batches = buildRssFeedItemCategorySqlBatches([
        {
          rss_feed_item_id: '00000000-0000-7000-8000-000000000001',
          categories: ['North', 'South'],
        },
        {
          rss_feed_item_id: '00000000-0000-7000-8000-000000000002',
          categories: ['East'],
        },
      ])
      expect(batches.map(batch => batch.length)).toEqual([2, 1])
      expect(batches.flat().map(row => row.category)).toEqual(['North', 'South', 'East'])
    } finally {
      restoreBatchSize()
    }
  })
})
