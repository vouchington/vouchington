import { describe, expect, it } from 'vitest'
import {
  addRssFeedItemSource,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  insertUserSavedRssFeedItem,
  setRssFeedOwningTopicVoteScore,
} from '@voucha/test-helpers'
import { setTestRssFeedDiscoverable } from '@voucha/test-helpers/entities/rss-feeds-discovery'
import { mergeTopicForTest, softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { getRssFeedItemRelationRows } from './profile-collection-ids.mts'
import { RSS_FEED_ITEM_LIST_TABLES } from './profile-collection-tables.mts'

type Source = { discoverable?: boolean; votes?: number }

/** A saved item in two enabled feeds. The `older` source was added before the `newer` one. */
async function savedItem(userId: string, older: Source = {}, newer: Source = {}) {
  async function createSource({ discoverable = true, votes = 0 }: Source) {
    const topic = await createTestTopic()
    const feedId = await createTestRssFeedWithTiming(topic.id)
    await Promise.all([
      setTestRssFeedDiscoverable(feedId, discoverable),
      setRssFeedOwningTopicVoteScore(feedId, votes, 0),
    ])
    return { feedId, topicId: topic.id }
  }
  const [first, second] = await Promise.all([createSource(older), createSource(newer)])
  const item = await createTestRssFeedItemWithUrl(first.feedId)
  await addRssFeedItemSource(second.feedId, item.id)
  await insertUserSavedRssFeedItem(userId, item.id)
  return { id: item.id, olderTopicId: first.topicId, newerTopicId: second.topicId }
}

async function listedIds(userId: string) {
  const rows = await getRssFeedItemRelationRows(RSS_FEED_ITEM_LIST_TABLES.saved, userId, 10, {})
  return rows.map(row => row.entity_id).toSorted()
}

// The list shows only whether an item is visible, so each case deletes or merges one feed's topic:
// the item leaves the list exactly when that feed ranks first.
describe('getRssFeedItemRelationRows primary source ranking', () => {
  it('ranks a discoverable feed above a higher-voted hidden one', async () => {
    const user = await createTestUser()
    const hiddenFeed = { discoverable: false, votes: 100 }
    const [visible, dropped] = await Promise.all([
      savedItem(user.id, hiddenFeed),
      savedItem(user.id, hiddenFeed),
    ])
    await Promise.all([
      softDeleteTopic(visible.olderTopicId, user.id),
      softDeleteTopic(dropped.newerTopicId, user.id),
    ])

    expect(await listedIds(user.id)).toEqual([visible.id])
  })

  it('ranks by topic vote score before source age', async () => {
    const user = await createTestUser()
    const [visible, dropped] = await Promise.all([
      savedItem(user.id, { votes: 1 }, { votes: 100 }),
      savedItem(user.id, { votes: 1 }, { votes: 100 }),
    ])
    await Promise.all([
      softDeleteTopic(visible.olderTopicId, user.id),
      softDeleteTopic(dropped.newerTopicId, user.id),
    ])

    expect(await listedIds(user.id)).toEqual([visible.id])
  })

  it('breaks a tie with the oldest source', async () => {
    const user = await createTestUser()
    const [visible, dropped] = await Promise.all([savedItem(user.id), savedItem(user.id)])
    await Promise.all([
      softDeleteTopic(visible.newerTopicId, user.id),
      softDeleteTopic(dropped.olderTopicId, user.id),
    ])

    expect(await listedIds(user.id)).toEqual([visible.id])
  })

  it('drops an item whose primary feed topic is merged', async () => {
    const [user, target] = await Promise.all([createTestUser(), createTestTopic()])
    const [visible, dropped] = await Promise.all([
      savedItem(user.id, { votes: 100 }, { votes: 1 }),
      savedItem(user.id, { votes: 100 }, { votes: 1 }),
    ])
    await Promise.all([
      mergeTopicForTest(visible.newerTopicId, target.id, user.id),
      mergeTopicForTest(dropped.olderTopicId, target.id, user.id),
    ])

    expect(await listedIds(user.id)).toEqual([visible.id])
  })
})
