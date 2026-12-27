import {
  addRssFeedItemSource,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  setRssFeedOwningTopicVoteScore,
} from '@voucha/test-helpers'
import { mergeTopicForTest, softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { describe, expect, it } from 'vitest'
import { getRssFeedItemById } from './get.mts'
import { getRssFeedItemEmbedsByItems } from './get-rss-feed-item-embeds.mts'

describe('the show of an RSS item embed', () => {
  it('is the feed the view ranks first', async () => {
    const { item, first } = await itemWithRankedFeeds()

    const embeds = await getRssFeedItemEmbedsByItems([item])

    expect(embeds[item.id]?.show_id).toBe(first)
    await expect(getRssFeedItemById(item.id)).resolves.toMatchObject({ rss_feed: { id: first } })
  })

  it('is not replaced by a lower-ranked feed when the view hides the item', async () => {
    const [deleted, merged, visible, user, target] = await Promise.all([
      itemWithRankedFeeds(),
      itemWithRankedFeeds(),
      itemWithRankedFeeds(),
      createTestUser(),
      createTestTopic(),
    ])
    await Promise.all([
      softDeleteTopic(deleted.firstTopicId, user.id),
      mergeTopicForTest(merged.firstTopicId, target.id, user.id),
    ])

    const embeds = await getRssFeedItemEmbedsByItems([deleted.item, merged.item, visible.item])

    expect(Object.keys(embeds)).toEqual([visible.item.id])
    await expect(getRssFeedItemById(deleted.item.id)).resolves.toBeNull()
    await expect(getRssFeedItemById(merged.item.id)).resolves.toBeNull()
  })
})

/** An item in two feeds; `first` outranks the other on topic votes alone. */
async function itemWithRankedFeeds() {
  const [firstTopic, secondTopic] = await Promise.all([createTestTopic(), createTestTopic()])
  const [first, second] = await Promise.all([
    createTestRssFeedWithTiming(firstTopic.id),
    createTestRssFeedWithTiming(secondTopic.id),
  ])
  const { id, urlId } = await createTestRssFeedItemWithUrl(second)
  await Promise.all([
    addRssFeedItemSource(first, id),
    setRssFeedOwningTopicVoteScore(first, 100, 0),
    setRssFeedOwningTopicVoteScore(second, 1, 0),
  ])
  return { item: { id, url: { id: urlId } }, first, firstTopicId: firstTopic.id }
}
