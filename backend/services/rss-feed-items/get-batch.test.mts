import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  addRssFeedItemSource,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  deleteRssFeedsByIds,
  setRssFeedItemMediaType,
} from '@voucha/test-helpers'
import { mergeTopicForTest } from '@voucha/test-helpers/entities/topics/deletion'
import { markTestTopicInactiveKeepingAliases } from '@voucha/test-helpers/publication-test-queries'
import {
  softDeleteTestRssFeed,
  softDeleteTestRssFeedItem,
} from '@voucha/test-helpers/entities/url-ranking'
import { getRssFeedItemById } from './get.mts'
import {
  filterRssFeedItemIdsByMediaType,
  getRssFeedItemsByIdBatch,
  getViewableRssFeedItemIds,
} from './get-batch.mts'

async function createFeed() {
  const topic = await createTestTopic({
    name: `RSS viewable ${randomUUID()}`,
    slug: `rss-viewable-${randomUUID()}`,
  })
  return { topicId: topic.id, feedId: await createTestRssFeedWithTiming(topic.id) }
}

async function createFeedItem() {
  const feed = await createFeed()
  const { id } = await createTestRssFeedItemWithUrl(feed.feedId)
  return { ...feed, id }
}

describe('get-batch', () => {
  it('getRssFeedItemsByIdBatch returns empty array for empty input', async () => {
    const results = await getRssFeedItemsByIdBatch([])
    expect(results).toEqual([])
  })

  it('getRssFeedItemsByIdBatch returns null for non-existent items while preserving order', async () => {
    const results = await getRssFeedItemsByIdBatch([randomUUID(), randomUUID()])

    expect(results).toHaveLength(2)
    expect(results[0]).toBeNull()
    expect(results[1]).toBeNull()
  })

  it('getRssFeedItemsByIdBatch preserves full projections, input order, duplicates, and null slots', async () => {
    const topic = await createTestTopic({
      name: `RSS batch hydration ${randomUUID()}`,
      slug: `rss-batch-hydration-${randomUUID()}`,
    })
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const first = await createTestRssFeedItemWithUrl(feedId)
    const second = await createTestRssFeedItemWithUrl(feedId)
    const missingId = randomUUID()

    const [expectedFirst, expectedSecond] = await Promise.all([
      getRssFeedItemById(first.id),
      getRssFeedItemById(second.id),
    ])
    expect(expectedFirst).not.toBeNull()
    expect(expectedSecond).not.toBeNull()

    const results = await getRssFeedItemsByIdBatch([second.id, missingId, first.id, second.id])

    expect(results).toEqual([expectedSecond, null, expectedFirst, expectedSecond])
  })

  it('getRssFeedItemsByIdBatch throws for invalid IDs', async () => {
    await expect(getRssFeedItemsByIdBatch(['invalid-id'])).rejects.toThrow(
      'Invalid RSS feed item ID: invalid-id',
    )
  })
})

describe('filterRssFeedItemIdsByMediaType', () => {
  it('returns an empty set for an empty id list without querying', async () => {
    await expect(filterRssFeedItemIdsByMediaType([], 'article')).resolves.toEqual(new Set())
  })

  it('rejects an invalid RSS feed item id', async () => {
    await expect(filterRssFeedItemIdsByMediaType(['not-a-uuid'], 'article')).rejects.toThrow(
      'Invalid RSS feed item ID: not-a-uuid',
    )
  })

  it('keeps only non-deleted ids that match media_type', async () => {
    const topic = await createTestTopic({
      name: `RSS media probe ${crypto.randomUUID()}`,
      slug: `rss-media-probe-${crypto.randomUUID()}`,
    })
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const article = await createTestRssFeedItemWithUrl(feedId)
    const audio = await createTestRssFeedItemWithUrl(feedId)
    await setRssFeedItemMediaType(article.id, 'article')
    await setRssFeedItemMediaType(audio.id, 'audio')

    await expect(
      filterRssFeedItemIdsByMediaType([article.id, audio.id], 'article'),
    ).resolves.toEqual(new Set([article.id]))
  })
})

describe('getViewableRssFeedItemIds', () => {
  it('accepts exactly the items the full hydration returns', async () => {
    const [live, deletedItem, noSource, deletedFeed, deletedTopic, mergedTopic] = await Promise.all(
      [
        createFeedItem(),
        createFeedItem(),
        createFeedItem(),
        createFeedItem(),
        createFeedItem(),
        createFeedItem(),
      ],
    )
    // The primary feed is chosen before its topic is checked: a later live feed never stands in.
    const deadPrimary = await createFeedItem()
    const deletedPrimary = await createFeedItem()
    const [backup, survivor, destination, admin] = await Promise.all([
      createFeed(),
      createFeed(),
      createFeed(),
      createTestUser({ administrator: true }),
    ])
    await addRssFeedItemSource(backup.feedId, deadPrimary.id)
    await addRssFeedItemSource(survivor.feedId, deletedPrimary.id)

    await softDeleteTestRssFeedItem(deletedItem.id)
    await deleteRssFeedsByIds([noSource.feedId])
    await softDeleteTestRssFeed(deletedFeed.feedId)
    await softDeleteTestRssFeed(deletedPrimary.feedId)
    await markTestTopicInactiveKeepingAliases(deletedTopic.topicId)
    await markTestTopicInactiveKeepingAliases(deadPrimary.topicId)
    await mergeTopicForTest(mergedTopic.topicId, destination.topicId, admin.id)

    const ids = [
      live,
      deletedItem,
      noSource,
      deletedFeed,
      deletedTopic,
      mergedTopic,
      deadPrimary,
      deletedPrimary,
    ].map(item => item.id)
    const [viewable, hydrated] = await Promise.all([
      getViewableRssFeedItemIds([...ids, randomUUID()]),
      getRssFeedItemsByIdBatch(ids),
    ])

    expect(viewable).toEqual(new Set([live.id, deletedPrimary.id]))
    expect(new Set(hydrated.flatMap(item => (item ? [item.id] : [])))).toEqual(viewable)
  })

  it('returns an empty set for an empty id list and rejects an invalid id', async () => {
    await expect(getViewableRssFeedItemIds([])).resolves.toEqual(new Set())
    await expect(getViewableRssFeedItemIds(['not-a-uuid'])).rejects.toThrow(
      'Invalid RSS feed item ID: not-a-uuid',
    )
  })
})
