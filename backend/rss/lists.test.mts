import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestRssFeedItemWithUrl,
  createTestUser,
  insertTestRssFeed,
  insertTestList,
  insertTestListRssFeedItem,
  insertTestTopic,
} from '@voucha/test-helpers'
import './index.mts'

describe('GET /rss/lists/:id', () => {
  it('returns a public list as RSS with its added items', async () => {
    const owner = await createTestUser()
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: 'Reading list RSS',
      description: 'A public list feed',
      visibility: 'public',
    })
    const topicId = await insertTestTopic({
      name: `List feed ${crypto.randomUUID()}`,
      slug: `list-feed-${crypto.randomUUID()}`,
      createdById: owner.id,
    })
    const feedId = await insertTestRssFeed({ topicId, title: `Feed ${crypto.randomUUID()}` })
    const item = await createTestRssFeedItemWithUrl(feedId, { title: 'Article added to list' })
    await insertTestListRssFeedItem({ listId: list.id, rssFeedItemId: item.id })

    const response = await createRequest().get(`/rss/lists/${list.id}`).expect(200)
    expect(response.headers['content-type']).toContain('application/rss+xml')
    expect(response.text).toContain('Reading list RSS')
    expect(response.text).toContain('Article added to list')
  })

  it.each(['private', 'unlisted'] as const)('does not expose a %s list', async visibility => {
    const owner = await createTestUser()
    const list = await insertTestList({ ownerUserId: owner.id, name: 'Hidden list', visibility })
    await createRequest().get(`/rss/lists/${list.id}`).expect(404)
  })
})
