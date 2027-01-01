import { describe, expect, it } from 'vitest'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
} from '@voucha/test-helpers'
import { hydrateNewsItems } from '@services/stories/news-item-hydration'
import { newsFeedResponse } from './news-feed-response.mts'

async function createItems(count: number) {
  const topic = await createTestTopic()
  const feed = await createTestRssFeedWithTiming(topic.id)
  return Promise.all(Array.from({ length: count }, () => createTestRssFeedItemWithUrl(feed)))
}

describe('news page item hydration', () => {
  it('returns the articles while the discussion post lookup is still pending', async () => {
    const [user, [item]] = await Promise.all([createTestUser(), createItems(1)])
    const storyPostIds = Promise.withResolvers<Record<string, string>>()

    const response = newsFeedResponse(
      user,
      hydrateNewsItems([item!.id], Promise.resolve({})),
      storyPostIds.promise,
    )

    expect(Object.keys(await response.rss_feed_items)).toEqual([item!.id])
    storyPostIds.resolve({})
    expect(await response.posts).toEqual({})
    await Promise.all([response.posts_metrics, response.rss_feed_item_elections])
  })

  it('loads an item shared by the page and its story groups once', async () => {
    const [first, second, third] = (await createItems(3)).map(item => item.id)

    const { items, itemIds } = hydrateNewsItems(
      [first!, second!],
      Promise.resolve({ preview: { item_ids: [second!, third!] } }),
      Promise.resolve({ expansion: { item_ids: [third!] } }),
    )

    expect(await itemIds).toEqual([first, second, third])
    expect((await items).map(item => item?.id)).toEqual([first, second, third])
  })
})
