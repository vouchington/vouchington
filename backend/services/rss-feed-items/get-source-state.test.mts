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
import { disableTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds'
import { mergeTopicForTest, softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { setTestRssFeedDiscoverable } from '@voucha/test-helpers/entities/rss-feeds-discovery'
import { softDeleteTestRssFeed } from '@voucha/test-helpers/entities/url-ranking'
import { getRssFeedItemById } from './get.mts'
import { getRssFeedItemSourceState, getVisibleRssFeedItemIds } from './get-source-state.mts'

/** An item in two feeds; `first` outranks `second` on topic votes alone. */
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

/** The same facts read from the view, which this lookup must keep matching. */
async function stateFromView(itemId: string) {
  const item = await getRssFeedItemById(itemId)
  return item && { id: item.id, is_discoverable: item.rss_feed.is_discoverable }
}

describe('getRssFeedItemSourceState', () => {
  it('reports the discoverability of the primary feed', async () => {
    const { itemId, first, second } = await itemWithRankedFeeds()
    expect(await getRssFeedItemSourceState(itemId)).toEqual({ id: itemId, is_discoverable: true })

    await setTestRssFeedDiscoverable(first, false)
    expect(await getRssFeedItemSourceState(itemId)).toEqual({ id: itemId, is_discoverable: true })
    expect(await stateFromView(itemId)).toEqual({ id: itemId, is_discoverable: true })

    await setTestRssFeedDiscoverable(second, false)
    expect(await getRssFeedItemSourceState(itemId)).toEqual({ id: itemId, is_discoverable: false })
    expect(await stateFromView(itemId)).toEqual({ id: itemId, is_discoverable: false })
  })

  it('ranks an enabled feed above a disabled, discoverable one', async () => {
    const { itemId, first, second } = await itemWithRankedFeeds()
    await Promise.all([disableTestRssFeed(first), setTestRssFeedDiscoverable(second, false)])

    expect(await getRssFeedItemSourceState(itemId)).toEqual({ id: itemId, is_discoverable: false })
    expect(await stateFromView(itemId)).toEqual({ id: itemId, is_discoverable: false })
  })

  it('returns nothing for an item that is missing, deleted or without a live feed', async () => {
    const [deleted, feedless] = await Promise.all([itemWithRankedFeeds(), itemWithRankedFeeds()])
    await softDeleteRssFeedItemsForTest([deleted.itemId])
    await softDeleteTestRssFeed(feedless.first)
    expect(await getRssFeedItemSourceState(feedless.itemId)).not.toBeNull()
    await softDeleteTestRssFeed(feedless.second)

    for (const id of [randomUUID(), deleted.itemId, feedless.itemId]) {
      expect(await getRssFeedItemSourceState(id)).toBeNull()
      expect(await stateFromView(id)).toBeNull()
    }
  })

  it('follows the view when a feed topic is deleted or merged', async () => {
    const [primaryDeleted, primaryMerged, otherDeleted, user, target] = await Promise.all([
      itemWithRankedFeeds(),
      itemWithRankedFeeds(),
      itemWithRankedFeeds(),
      createTestUser(),
      createTestTopic(),
    ])
    await Promise.all([
      softDeleteTopic(primaryDeleted.firstTopic.id, user.id),
      mergeTopicForTest(primaryMerged.firstTopic.id, target.id, user.id),
      softDeleteTopic(otherDeleted.secondTopic.id, user.id),
    ])

    for (const { itemId } of [primaryDeleted, primaryMerged]) {
      expect(await getRssFeedItemSourceState(itemId)).toBeNull()
      expect(await stateFromView(itemId)).toBeNull()
    }
    const visible = { id: otherDeleted.itemId, is_discoverable: true }
    expect(await getRssFeedItemSourceState(otherDeleted.itemId)).toEqual(visible)
    expect(await stateFromView(otherDeleted.itemId)).toEqual(visible)
  })
})

describe('getVisibleRssFeedItemIds', () => {
  it('returns the same items as the view', async () => {
    const [visible, deleted, feedless, topicDeleted, topicMerged, otherTopicDeleted, user, target] =
      await Promise.all([
        itemWithRankedFeeds(),
        itemWithRankedFeeds(),
        itemWithRankedFeeds(),
        itemWithRankedFeeds(),
        itemWithRankedFeeds(),
        itemWithRankedFeeds(),
        createTestUser(),
        createTestTopic(),
      ])
    await Promise.all([
      softDeleteRssFeedItemsForTest([deleted.itemId]),
      softDeleteTestRssFeed(feedless.first),
      softDeleteTestRssFeed(feedless.second),
      softDeleteTopic(topicDeleted.firstTopic.id, user.id),
      mergeTopicForTest(topicMerged.firstTopic.id, target.id, user.id),
      softDeleteTopic(otherTopicDeleted.secondTopic.id, user.id),
    ])
    const shown = [visible.itemId, otherTopicDeleted.itemId]
    const hidden = [
      randomUUID(),
      deleted.itemId,
      feedless.itemId,
      topicDeleted.itemId,
      topicMerged.itemId,
    ]

    expect(await getVisibleRssFeedItemIds([...hidden, ...shown])).toEqual(new Set(shown))
    for (const id of shown) expect(await stateFromView(id)).not.toBeNull()
    for (const id of hidden) expect(await stateFromView(id)).toBeNull()
  })
})
