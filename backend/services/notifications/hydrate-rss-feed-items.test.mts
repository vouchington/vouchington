import { createHash } from 'node:crypto'
import { addUrl } from '@services/urls'
import { createRandomString, createTestTopic, insertTestRssFeedItem } from '@voucha/test-helpers'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { describe, expect, it } from 'vitest'
import { readRssFeedItems } from './hydrate-rss-feed-items.mts'

describe('the feed name of a notification', () => {
  it("uses the title in the topic's name when the feed has none", async () => {
    const random = createRandomString(8)
    const hostname = `${random}.example.com`
    const topic = await createTestTopic({
      hostname,
      name: `Harbor Notes (https://${hostname}/feed.xml)`,
      slug: `untitled-notification-feed-${random}`,
      topic_type: 'rss_feed',
    })
    const { id: rssFeedId } = await createTestRssFeed({ topicId: topic.id, untitled: true })
    const url = `https://${hostname}/article`
    const itemId = await insertTestRssFeedItem({
      rssFeedId,
      urlId: (await addUrl(null, url, { content_type: 'text/html' }))!.id,
      guid: url,
      itemData: { title: 'Article' },
      contentSha256: createHash('sha256').update(url).digest(),
    })

    const [item] = await readRssFeedItems([itemId], {})

    expect(item?.feed_name).toBe('Harbor Notes')
  })
})
