import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestRssFeedItemWithUrl,
  createTestUser,
  insertTestPost,
  insertTestRssFeed,
  insertTestList,
  insertTestListRssFeedItem,
  insertTestTopic,
} from '@voucha/test-helpers'
import './index.mts'
import { getSiteUrl } from '@modules/utils'
import { addListItem } from '@services/lists'

describe('GET /rss/lists/:id', () => {
  it('returns a public list as RSS with its added items', async () => {
    const owner = await createTestUser()
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: 'Reading <script> list',
      description: '<script>unsafe()</script>',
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
    const postSlug = `rss-list-post-${crypto.randomUUID()}`
    const postId = await insertTestPost({
      title: 'Post added to list',
      slug: postSlug,
      createdById: owner.id,
      markdown: 'Public list feed test',
    })
    await addListItem(list.id, 'post', postId)

    const response = await createRequest().get(`/rss/lists/${list.id}`).expect(200)
    expect(response.headers['content-type']).toContain('application/rss+xml')
    expect(response.headers['cache-control']).toBe('private, no-store')
    expect(response.text).toContain('Reading <script> list')
    expect(response.text).toContain('&lt;script&gt;unsafe()&lt;/script&gt;')
    expect(response.text).toContain('Added to Reading &lt;script&gt; list')
    expect(response.text).toContain('Article added to list')
    expect(response.text).toContain('https://example.com/')
    expect(response.text).toContain(getSiteUrl(`/discussion/${postSlug}`))
  })

  it.each(['private', 'unlisted'] as const)('does not expose a %s list', async visibility => {
    const owner = await createTestUser()
    const list = await insertTestList({ ownerUserId: owner.id, name: 'Hidden list', visibility })
    await createRequest().get(`/rss/lists/${list.id}`).expect(404)
  })
})
