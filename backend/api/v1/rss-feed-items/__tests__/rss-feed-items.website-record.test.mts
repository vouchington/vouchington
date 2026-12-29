import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
} from '@voucha/test-helpers'

describe('feed website records', () => {
  const PUBLIC_KEYS = ['__entity_type', 'hostname', 'id', 'topic_id']
  let feedId: string
  let itemId: string

  beforeAll(async () => {
    const topic = await createTestTopic({ user: await createTestUser() })
    feedId = await createTestRssFeedWithTiming(topic.id)
    itemId = (await createTestRssFeedItemWithUrl(feedId)).id
  })

  it('embeds only the public website fields in a feed item and its feeds', async () => {
    const response = await createRequest().get(`/api/v1/rss-feed-items/${itemId}`).expect(200)
    const { url, rss_feed: feed, rss_feed_sources: sources } = response.body.rss_feed_item
    for (const record of [url, feed.rss_feed_url, sources[0].rss_feed_url]) {
      expect(Object.keys(record.hostname).toSorted()).toEqual(PUBLIC_KEYS)
    }
  })

  it('embeds only the public website fields in a feed', async () => {
    const response = await createRequest().get(`/api/v1/rss-feeds/${feedId}`).expect(200)
    const { hostname } = response.body.rss_feed.rss_feed_url
    expect(Object.keys(hostname).toSorted()).toEqual(PUBLIC_KEYS)
  })
})
