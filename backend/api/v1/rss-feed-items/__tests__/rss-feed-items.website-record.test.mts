import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestRssFeedWithTiming, createTestTopic, createTestUser } from '@voucha/test-helpers'

describe('feed website records', () => {
  const PUBLIC_KEYS = ['__entity_type', 'hostname', 'id', 'topic_id']
  let feedId: string

  beforeAll(async () => {
    const topic = await createTestTopic({ user: await createTestUser() })
    feedId = await createTestRssFeedWithTiming(topic.id)
  })

  it('embeds only the public website fields in a feed', async () => {
    const response = await createRequest().get(`/api/v1/rss-feeds/${feedId}`).expect(200)
    const { hostname } = response.body.rss_feed.rss_feed_url
    expect(Object.keys(hostname).toSorted()).toEqual(PUBLIC_KEYS)
  })
})
