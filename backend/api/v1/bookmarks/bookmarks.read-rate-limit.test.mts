import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { bookmarksWorkConfig, bookmarksWorkMaxValues } from '@services/bookmarks/work-limits'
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
      bookmarksWorkConfig.waitForInitialization(),
      routeRateLimitConfig.waitForInitialization(),
      rateLimitConfig.waitForInitialization(),
    ])
    bookmarksWorkConfig.unsubscribe()
    routeRateLimitConfig.unsubscribe()
    rateLimitConfig.unsubscribe()
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: true })
    overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      ...tiers('read', 50),
      ...tiers('write', 2),
    })
  })

  afterAll(async () => {
    await closeScopedDynamicConfigContext([
      bookmarksWorkConfig,
      routeRateLimitConfig,
      rateLimitConfig,
    ])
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

  it('reports a lowered cap without spending article allowance', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(rateLimitConfig, tiers('read', 4)))
    onTestFinished(
      overrideDynamicConfigFieldsForTest(bookmarksWorkConfig, { set_bookmark_max_targets: 10 }),
    )
    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    const put = (count: number) =>
      request.put('/api/v1/bookmarks/batch').send({
        entity_type: 'rss_feed_item',
        predicate: 'read',
        entity_ids: Array.from({ length: count }, () => crypto.randomUUID()),
      })

    await put(11).expect(422).expect('X-Bookmark-Batch-Limit', '10')
    await put(10).expect(200)
    await put(11).expect(422).expect('X-Bookmark-Batch-Limit', '10')
  })

  it('refuses a batch once its articles pass the account limit, and charges nothing for it', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(rateLimitConfig, tiers('read', 4)))
    const [reader, topic] = await Promise.all([createTestUser(), createTestTopic()])
    const feedId = await insertTestRssFeed({
      topicId: topic.id,
      title: `Article limit feed ${crypto.randomUUID().slice(0, 8)}`,
    })
    const { id: itemId } = await createTestRssFeedItemWithUrl(feedId)
    const request = createRequest()
    await request.authenticateAs(reader)
    const putBatch = (entityIds: string[]) =>
      request
        .put('/api/v1/bookmarks/batch')
        .send({ entity_type: 'rss_feed_item', predicate: 'read', entity_ids: entityIds })
    const unavailable = (count: number) => Array.from({ length: count }, () => crypto.randomUUID())

    const admitted = await putBatch(unavailable(12)).expect(200)
    expect(admitted.headers['x-ratelimit-limit']).toBe('4')

    const refused = await putBatch([itemId, ...unavailable(11)]).expect(429)
    expect(refused.headers['x-ratelimit-limit']).toBe('20')
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0)
    const bookmarks = `/api/v1/bookmarks/rss_feed_item/${itemId}`
    const lookup = await request.get(bookmarks).expect(200)
    expect(lookup.body.bookmarks.read).toBeFalsy()

    await putBatch([itemId, ...unavailable(6)]).expect(200, { entity_ids: [itemId] })
  })

  it('admits the largest batch for a new account at the default limits', async () => {
    const { read_tier0: threshold } = rateLimitConfig.defaultFields
    onTestFinished(
      overrideDynamicConfigFieldsForTest(rateLimitConfig, tiers('read', Number(threshold))),
    )
    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    await request
      .put('/api/v1/bookmarks/batch')
      .send({
        entity_type: 'rss_feed_item',
        predicate: 'read',
        entity_ids: Array.from({ length: bookmarksWorkMaxValues.set_bookmark_max_targets }, () =>
          crypto.randomUUID(),
        ),
      })
      .expect(200, { entity_ids: [] })
  })
})
