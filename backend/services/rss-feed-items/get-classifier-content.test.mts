import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  addRssFeedItemSource,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  setRssFeedOwningTopicVoteScore,
  softDeleteRssFeedItemsForTest,
} from '@voucha/test-helpers'
import { mergeTopicForTest, softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { setTestRssFeedDiscoverable } from '@voucha/test-helpers/entities/rss-feeds-discovery'
import { disableTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds-state'
import { softDeleteTestRssFeed } from '@voucha/test-helpers/entities/url-ranking'
import { getRssFeedItemById } from './get.mts'
import { getRssFeedItemClassifierContent } from './get-classifier-content.mts'

/** An item in two enabled, discoverable feeds; `first` outranks `second` on topic votes alone. */
async function itemWithRankedFeeds() {
  const [firstTopic, secondTopic] = await Promise.all([createTestTopic(), createTestTopic()])
  const [first, second] = await Promise.all([
    createTestRssFeedWithTiming(firstTopic.id),
    createTestRssFeedWithTiming(secondTopic.id),
  ])
  const item = await createTestRssFeedItemWithUrl(second)
  await Promise.all([
    addRssFeedItemSource(first, item.id),
    setRssFeedOwningTopicVoteScore(first, 100, 0),
    setRssFeedOwningTopicVoteScore(second, 1, 0),
    setTestRssFeedDiscoverable(first, true),
    setTestRssFeedDiscoverable(second, true),
  ])
  return { itemId: item.id, first, second, firstTopic, secondTopic }
}

/** The same content read from the view, which this read must keep matching. */
async function contentFromView(itemId: string) {
  const item = await getRssFeedItemById(itemId)
  return (
    item && {
      id: item.id,
      published_at: item.published_at,
      data: item.data,
      rss_feed: { title: item.rss_feed.title },
    }
  )
}

describe('getRssFeedItemClassifierContent', () => {
  it('takes the feed title from the feed the view ranks first', async () => {
    const [byVotes, disabled, hidden] = await Promise.all([
      itemWithRankedFeeds(),
      itemWithRankedFeeds(),
      itemWithRankedFeeds(),
    ])
    await Promise.all([
      disableTestRssFeed(disabled.first),
      // Enablement outranks discoverability, so the enabled feed still wins while hidden.
      setTestRssFeedDiscoverable(disabled.second, false),
      setTestRssFeedDiscoverable(hidden.first, false),
    ])

    const itemIds = [byVotes.itemId, disabled.itemId, hidden.itemId]
    const content = await getRssFeedItemClassifierContent(itemIds)
    const fromView = await Promise.all(itemIds.map(contentFromView))

    expect(itemIds.map(id => content.get(id))).toEqual(fromView)
    // The three items resolve to three different feeds, so a wrong winner cannot match by chance.
    expect(new Set(fromView.map(item => item?.rss_feed.title)).size).toBe(3)
  })

  it('leaves out the items the view hides and keeps the rest of the batch', async () => {
    const [visible, deleted, feedless, topicDeleted, topicMerged, user, target] = await Promise.all(
      [
        itemWithRankedFeeds(),
        itemWithRankedFeeds(),
        itemWithRankedFeeds(),
        itemWithRankedFeeds(),
        itemWithRankedFeeds(),
        createTestUser(),
        createTestTopic(),
      ],
    )
    await Promise.all([
      softDeleteRssFeedItemsForTest([deleted.itemId]),
      softDeleteTestRssFeed(feedless.first),
      softDeleteTestRssFeed(feedless.second),
      softDeleteTopic(topicDeleted.firstTopic.id, user.id),
      mergeTopicForTest(topicMerged.firstTopic.id, target.id, user.id),
    ])

    const hiddenIds = [
      randomUUID(),
      deleted.itemId,
      feedless.itemId,
      topicDeleted.itemId,
      topicMerged.itemId,
    ]
    const content = await getRssFeedItemClassifierContent([
      ...hiddenIds,
      visible.itemId,
      visible.itemId,
    ])

    expect([...content.keys()]).toEqual([visible.itemId])
    expect(await Promise.all(hiddenIds.map(contentFromView))).toEqual(hiddenIds.map(() => null))
  })
})
