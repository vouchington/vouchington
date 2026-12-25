import { createHash } from 'node:crypto'
import { getRssFeedItemById } from '@services/rss-feed-items/get'
import { getRssFeedItemsByIdBatch } from '@services/rss-feed-items/get-batch'
import {
  createRandomString,
  createTestTopic,
  insertTestRssFeedItem,
  insertTestUrl,
} from '@voucha/test-helpers'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { describe, expect, it } from 'vitest'
import { getRssFeedsByIdBatch } from '../get-batch.mts'
import { getRssFeedById } from '../get.mts'
import { searchRssFeeds } from '../search.mts'
import { updateRssFeedById } from '../update.mts'

async function seedUntitledFeed(topicTitle: string) {
  const random = createRandomString(8)
  const hostname = `${random}.example.com`
  const topic = await createTestTopic({
    hostname,
    name: `${topicTitle}(https://${hostname}/feed.xml)`,
    slug: `untitled-feed-${random}`,
    topic_type: 'rss_feed',
  })
  const { id } = await createTestRssFeed({ topicId: topic.id })
  await updateRssFeedById(id, { title: null })
  const feed = await getRssFeedById(id)
  const url = `https://${hostname}/article`
  const itemId = await insertTestRssFeedItem({
    rssFeedId: id,
    urlId: await insertTestUrl({ url, hostnameId: feed!.rss_feed_url.hostname.id }),
    guid: url,
    itemData: { title: 'Article' },
    contentSha256: createHash('sha256').update(url).digest(),
  })
  return { id, itemId, topicId: topic.id }
}

describe('the title of a feed whose publisher gave none', () => {
  it.each([
    ["the one in its topic's name", 'Harbor Notes ', 'Harbor Notes'],
    ['a label when the topic has none either', '', 'Untitled'],
  ])('is %s, however the feed is read', async (_name, topicTitle, expected) => {
    const { id, itemId, topicId } = await seedUntitledFeed(topicTitle)

    const [byId, batch, found, item, items] = await Promise.all([
      getRssFeedById(id),
      getRssFeedsByIdBatch([id]),
      searchRssFeeds({ topic_ids: [topicId], is_enabled: null }),
      getRssFeedItemById(itemId),
      getRssFeedItemsByIdBatch([itemId]),
    ])

    expect(byId?.title).toBe(expected)
    expect(batch.map(feed => feed?.title)).toEqual([expected])
    expect(found.map(feed => feed.title)).toEqual([expected])
    for (const read of [item, items[0]]) {
      expect(read?.rss_feed.title).toBe(expected)
      expect(read?.rss_feed_sources?.map(feed => feed.title)).toEqual([expected])
    }
  })
})
