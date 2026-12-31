import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
} from '@voucha/test-helpers'

const ENDPOINT = '/api/v1/bookmarks/batch'
const readBatch = (entity_ids: string[]) => ({
  entity_type: 'rss_feed_item',
  predicate: 'read',
  entity_ids,
})

describe('PUT /api/v1/bookmarks/batch', () => {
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
