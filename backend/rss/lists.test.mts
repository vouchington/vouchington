import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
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
import { addListItem, listRssConfig } from '@services/lists'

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
    const articleSlug = `rss-list-root-article-${crypto.randomUUID()}`
    const articleId = await insertTestPost({
      title: 'Root article for comment',
      slug: articleSlug,
      createdById: owner.id,
      postType: 'article',
      markdown: 'Root article body',
    })
    const commentId = await insertTestPost({
      title: 'Comment added to list',
      slug: `rss-list-comment-${crypto.randomUUID()}`,
      createdById: owner.id,
      postType: 'comment',
      rootId: articleId,
      parentId: articleId,
      markdown: 'Comment body',
    })
    await addListItem(list.id, 'post', commentId)

    const response = await createRequest().get(`/rss/lists/${list.id}`).expect(200)
    expect(response.headers['content-type']).toContain('application/rss+xml')
    expect(response.headers['cache-control']).toBe('private, no-store')
    expect(response.text).toContain('Reading <script> list')
    expect(response.text).toContain('&lt;script&gt;unsafe()&lt;/script&gt;')
    expect(response.text).toContain('Added to Reading &lt;script&gt; list')
    expect(response.text).toContain('Article added to list')
    expect(response.text).toContain('https://example.com/')
    expect(response.text).toContain(getSiteUrl(`/discussion/${postSlug}`))
    expect(response.text).toContain('Comment added to list')
    expect(response.text).toContain(getSiteUrl(`/article/${articleId}/comment/${commentId}`))
  })

  it.each(['private', 'unlisted'] as const)('does not expose a %s list', async visibility => {
    const owner = await createTestUser()
    const list = await insertTestList({ ownerUserId: owner.id, name: 'Hidden list', visibility })
    await createRequest().get(`/rss/lists/${list.id}`).expect(404)
  })

  it('uses the runtime entry limit', async () => {
    const restore = overrideDynamicConfigFieldsForTest(listRssConfig, { entry_limit: 1 })
    try {
      const owner = await createTestUser()
      const list = await insertTestList({
        ownerUserId: owner.id,
        name: 'Capped RSS list',
        visibility: 'public',
      })
      const topicId = await insertTestTopic({
        name: `List RSS cap ${crypto.randomUUID()}`,
        slug: `list-rss-cap-${crypto.randomUUID()}`,
        createdById: owner.id,
      })
      const feedId = await insertTestRssFeed({
        topicId,
        title: `List RSS cap ${crypto.randomUUID()}`,
      })
      const first = await createTestRssFeedItemWithUrl(feedId, { title: 'Earlier list item' })
      const second = await createTestRssFeedItemWithUrl(feedId, { title: 'Later list item' })
      await insertTestListRssFeedItem({ listId: list.id, rssFeedItemId: first.id })
      await insertTestListRssFeedItem({ listId: list.id, rssFeedItemId: second.id })

      const response = await createRequest().get(`/rss/lists/${list.id}`).expect(200)
      expect(response.text).toContain('Later list item')
      expect(response.text).not.toContain('Earlier list item')
    } finally {
      restore()
    }
  })
})
