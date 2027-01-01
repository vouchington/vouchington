import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'
import { rateLimitConfig } from '@services/user-rate-limits/config'
import {
  createTestRssFeedItemWithUrl,
  createTestTopic,
  createTestUser,
  insertTestRssFeed,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { closeScopedDynamicConfigContext } from '@voucha/test-helpers/dynamic-config'

const tiers = (category: 'read' | 'write', threshold: number) =>
  Object.fromEntries([0, 1, 2, 3, 4, 5].map(tier => [`${category}_tier${tier}`, threshold]))

describe('bookmark rate limits', () => {
  beforeAll(async () => {
    await Promise.all([
      routeRateLimitConfig.waitForInitialization(),
      rateLimitConfig.waitForInitialization(),
    ])
    routeRateLimitConfig.unsubscribe()
    rateLimitConfig.unsubscribe()
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: true })
    overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      ...tiers('read', 50),
      ...tiers('write', 2),
    })
  })

  afterAll(async () => {
    await closeScopedDynamicConfigContext([routeRateLimitConfig, rateLimitConfig])
  })

  it('keeps marking articles read after follows have used up the write limit', async () => {
    const [reader, topic] = await Promise.all([createTestUser(), createTestTopic()])
    const feedId = await insertTestRssFeed({
      topicId: topic.id,
      title: `Read limit feed ${crypto.randomUUID().slice(0, 8)}`,
    })
    const { id: itemId } = await createTestRssFeedItemWithUrl(feedId)
    const request = createRequest()
    await request.authenticateAs(reader)
    const follow = `/api/v1/bookmarks/topic/${topic.id}/follow`
    const read = `/api/v1/bookmarks/rss_feed_item/${itemId}/read`

    await request.put(follow).expect(200)
    await request.put(follow).expect(429)

    const marked = await request.put(read).expect(200)
    expect(marked.headers['x-ratelimit-limit']).toBe('50')
    await request.delete(read).expect(204)
    await request.put(read).expect(200)
    await request.delete(read).expect(204)

    const batch = { entity_type: 'rss_feed_item', predicate: 'read', entity_ids: [itemId] }
    await request.put('/api/v1/bookmarks/batch').send(batch).expect(200)
    await request.put('/api/v1/bookmarks/batch').send(batch).expect(200)
  })
})
