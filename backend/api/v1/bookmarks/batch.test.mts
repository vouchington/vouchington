import { describe, expect, it, onTestFinished } from 'vitest'
import { bookmarksWorkConfig } from '@services/bookmarks/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityListItem,
} from '@voucha/test-helpers'

const ENDPOINT = '/api/v1/bookmarks/batch'
const readBatch = (entity_ids: string[]) => ({
  entity_type: 'rss_feed_item',
  predicate: 'read',
  entity_ids,
})

describe('PUT /api/v1/bookmarks/batch', () => {
  it('advertises the lowered cap in signed-in listings', async () => {
    const [reader, topic] = await Promise.all([createTestUser(), createTestTopic()])
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const community = await insertTestCommunity({ createdById: reader.id, visibility: 'public' })
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'rss_feed',
      entityId: feedId,
      addedById: reader.id,
    })
    await createTestRssFeedItemWithUrl(feedId)
    const request = createRequest()
    await request.authenticateAs(reader)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(bookmarksWorkConfig, { set_bookmark_max_targets: 1 }),
    )
    const listings = await Promise.all([
      request.get(`/api/v1/rss-feed-items?media_type=article&topics=${topic.id}`).expect(200),
      request.get(`/api/v1/communities/${community.slug}/news`).expect(200),
      request.get('/api/v1/feeds/rss_feed_items/any').expect(200),
    ])
    for (const listing of listings) expect(listing.body.bookmark_batch_limit).toBe(1)
  })

  it('advertises the inline read batch settings in signed-in listings', async () => {
    const reader = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(reader)
    await bookmarksWorkConfig.waitForInitialization()
    const listing = () => request.get('/api/v1/feeds/rss_feed_items/any').expect(200)

    expect((await listing()).body).toMatchObject({
      bookmark_batch_limit: 25,
      bookmark_batch_delay_ms: 200,
    })
    onTestFinished(
      overrideDynamicConfigFieldsForTest(bookmarksWorkConfig, {
        inline_read_batch_size: 10,
        inline_read_batch_delay_ms: 750,
      }),
    )
    expect((await listing()).body).toMatchObject({
      bookmark_batch_limit: 10,
      bookmark_batch_delay_ms: 750,
    })
  })

  it('sets two read bookmarks in one batch and skips an unavailable item', async () => {
    const [reader, topic] = await Promise.all([createTestUser(), createTestTopic()])
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const [first, second] = await Promise.all([
      createTestRssFeedItemWithUrl(feedId),
      createTestRssFeedItemWithUrl(feedId),
    ])
    const request = createRequest()
    await request.authenticateAs(reader)
    const targets = [first.id, crypto.randomUUID(), second.id, first.id]
    const result = await request.put(ENDPOINT).send(readBatch(targets)).expect(200)
    expect(result.body).toEqual({ entity_ids: [first.id, second.id] })
    const lookup = await request.get(`/api/v1/bookmarks/rss_feed_item/${second.id}`).expect(200)
    expect(lookup.body).toEqual({ bookmarks: { read: true } })
  })

  it('rejects a changed viewer and advertises the runtime cap before writing', async () => {
    const [reader, topic] = await Promise.all([createTestUser(), createTestTopic()])
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const item = await createTestRssFeedItemWithUrl(feedId)
    const request = createRequest()
    await request.authenticateAs(reader)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(bookmarksWorkConfig, { set_bookmark_max_targets: 1 }),
    )
    await request
      .put(ENDPOINT)
      .set('X-Expected-Viewer-Id', crypto.randomUUID())
      .send(readBatch([item.id]))
      .expect(409)
    await request
      .put(ENDPOINT)
      .send(readBatch([item.id, crypto.randomUUID()]))
      .expect(422)
      .expect('X-Bookmark-Batch-Limit', '1')
    const lookup = await request.get(`/api/v1/bookmarks/rss_feed_item/${item.id}`).expect(200)
    expect(lookup.body.bookmarks.read).toBeFalsy()
    await request
      .put(ENDPOINT)
      .set('X-Expected-Viewer-Id', reader.id)
      .send(readBatch([item.id]))
      .expect(200, { entity_ids: [item.id] })
    const path = `/api/v1/bookmarks/rss_feed_item/${item.id}/read`
    await request.put(path).set('X-Expected-Viewer-Id', crypto.randomUUID()).expect(409)
    await request.delete(path).set('X-Expected-Viewer-Id', crypto.randomUUID()).expect(409)
    await request.delete(path).set('X-Expected-Viewer-Id', reader.id).expect(204)
  })

  it('requires authentication and validates the requested batch', async () => {
    const request = createRequest()
    await request
      .put(ENDPOINT)
      .send(readBatch([crypto.randomUUID()]))
      .expect(401)
    await request.authenticateAs(await createTestUser())
    await request
      .put(ENDPOINT)
      .send(readBatch(['not-a-uuid']))
      .expect(422)
    await request
      .put(ENDPOINT)
      .send({ ...readBatch([crypto.randomUUID()]), predicate: 'save' })
      .expect(422)
  })
})
