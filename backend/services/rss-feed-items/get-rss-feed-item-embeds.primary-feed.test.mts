import { setRssFeedItemMediaDetails } from '@voucha/test-helpers/entities/rss-feed-items-media'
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
import { getUrlEmbedByUrlId, getUrlEmbedsByUrlIds } from './get-url-embed.mts'

describe('the show of an RSS item embed', () => {
  it('is the feed the view ranks first', async () => {
    const { item, first } = await itemWithRankedFeeds()

    const embeds = await getRssFeedItemEmbedsByItems([item])

    const feed = (await getRssFeedItemById(item.id))!.rss_feed
    expect(feed.id).toBe(first)
    expect(embeds[item.id]).toMatchObject({
      show_id: first,
      show_title: feed.title ?? null,
      show_topic_slug: feed.topic!.slug,
      show_topic_type: feed.topic!.topic_type,
    })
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

describe('the show of a URL embed', () => {
  it('is the feed the view ranks first, not the feed with the lowest id', async () => {
    const { item, first, second } = await itemWithRankedFeeds()
    expect([first, second].toSorted()).toEqual([second, first])

    const embed = await getUrlEmbedByUrlId(item.url.id)

    expect(embed).toMatchObject({ rss_feed_item_id: item.id, show_id: first })
  })

  it('is empty, on an embed that still plays the item, when the view hides the item', async () => {
    const [deleted, merged, visible, user, target] = await Promise.all([
      itemWithRankedFeeds(),
      itemWithRankedFeeds(),
      itemWithRankedFeeds(),
      createTestUser(),
      createTestTopic(),
    ])
    await Promise.all([
      ...[deleted, merged].map(({ item }) =>
        setRssFeedItemMediaDetails(item.id, {
          mediaType: 'audio',
          enclosureUrl: 'https://example.com/episode.mp3',
          enclosureType: 'audio/mpeg',
          durationSeconds: 61,
          thumbnailUrl: null,
        }),
      ),
      softDeleteTopic(deleted.firstTopicId, user.id),
      mergeTopicForTest(merged.firstTopicId, target.id, user.id),
    ])

    const embeds = await getUrlEmbedsByUrlIds([
      deleted.item.url.id,
      merged.item.url.id,
      visible.item.url.id,
    ])

    const noShow = {
      media_type: 'audio',
      enclosure_url: 'https://example.com/episode.mp3',
      show_id: null,
      show_title: null,
      show_topic_slug: null,
      show_topic_type: null,
    }
    expect(embeds[deleted.item.url.id]).toMatchObject({
      ...noShow,
      rss_feed_item_id: deleted.item.id,
    })
    expect(embeds[merged.item.url.id]).toMatchObject({
      ...noShow,
      rss_feed_item_id: merged.item.id,
    })
    expect(embeds[visible.item.url.id]?.show_id).toBe(visible.first)
  })
})

/**
 * An item in two feeds; `first` outranks `second` on topic votes alone, and has the higher id, so a
 * read that takes the lowest feed id picks the wrong one.
 */
async function itemWithRankedFeeds() {
  const [firstTopic, secondTopic] = await Promise.all([createTestTopic(), createTestTopic()])
  const second = await createTestRssFeedWithTiming(secondTopic.id)
  const first = await createTestRssFeedWithTiming(firstTopic.id)
  const { id, urlId } = await createTestRssFeedItemWithUrl(second)
  await Promise.all([
    addRssFeedItemSource(first, id),
    setRssFeedOwningTopicVoteScore(first, 100, 0),
    setRssFeedOwningTopicVoteScore(second, 1, 0),
  ])
  return { item: { id, url: { id: urlId } }, first, second, firstTopicId: firstTopic.id }
}
