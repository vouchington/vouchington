import { beforeAll, describe, expect, it } from 'vitest'
import type { PrivateUser } from '@services/users/types'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createRandomString,
  createTestPost,
  createTestRssFeedItemWithUrl,
  createTestTopic,
  createTestUser,
  insertTestRssFeed,
} from '@voucha/test-helpers'
import searchTopicsTool from '@voucha/mcp/search-topics'
import { searchRssFeedsTool } from '@voucha/mcp/rss-feed-reads'
import searchCommunitiesTool from '@voucha/mcp/search-communities'
import { MCP_DOMAIN_ERROR_CODES } from '../../../../services/mcp-tools/domain-error-codes.mts'

const words = (count: number) => Array.from({ length: count }, (_, i) => `term${i}`).join(' ')

describe('name search word limit on API routes and MCP tools', () => {
  let user: PrivateUser
  let overLongText: string
  let postId: string
  let newsId: string

  beforeAll(async () => {
    user = await createTestUser()
    const suffix = createRandomString(8).toLowerCase()
    overLongText = Array.from({ length: 17 }, (_, i) => `${suffix}w${i}`).join(' ')
    const post = await createTestPost({ user, title: overLongText })
    postId = post.id
    const topic = await createTestTopic({ user })
    const feedId = await insertTestRssFeed({ topicId: topic.id, title: `Feed ${suffix}` })
    const item = await createTestRssFeedItemWithUrl(feedId, { title: overLongText })
    newsId = item.id
  })

  it.each([
    ['/api/v1/topics', 'q', undefined],
    ['/api/v1/topics', 'text_search_query', undefined],
    ['/api/v1/rss-feeds', 'q', undefined],
    ['/api/v1/rss-feeds', 'text_search_query', undefined],
    ['/api/v1/communities', 'q', undefined],
    ['/api/v1/fediverse/instances', 'q', undefined],
    ['/api/v1/search', 'q', 'sources'],
    ['/api/v1/search', 'q', 'lists'],
  ] as const)(
    'returns 422 NAME_SEARCH_TOO_LONG for 17 words on %s (%s, group=%s)',
    async (path, param, group) => {
      const response = await createRequest()
        .get(path)
        .query({ [param]: words(17), ...(group ? { group } : {}) })
        .expect(422)

      expect(response.body).toMatchObject({
        code: 'NAME_SEARCH_TOO_LONG',
        limit: 16,
      })
    },
  )

  it('accepts 16 words on list routes', async () => {
    const query = words(16)
    await createRequest().get('/api/v1/topics').query({ q: query }).expect(200)
    await createRequest().get('/api/v1/rss-feeds').query({ q: query }).expect(200)
    await createRequest().get('/api/v1/communities').query({ q: query }).expect(200)
    await createRequest().get('/api/v1/fediverse/instances').query({ q: query }).expect(200)
    await createRequest().get('/api/v1/search').query({ q: query, group: 'sources' }).expect(200)
    await createRequest().get('/api/v1/search').query({ q: query, group: 'lists' }).expect(200)
  })

  it('keeps returning posts and news on GET /api/v1/search and skips the four name searches', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request.get('/api/v1/search').query({ q: overLongText }).expect(200)

    expect(response.body.posts.map((post: { id: string }) => post.id)).toContain(postId)
    expect(response.body.news.map((item: { id: string }) => item.id)).toContain(newsId)
    expect(response.body.topics).toEqual([])
    expect(response.body.communities).toEqual([])
    expect(response.body.sources).toEqual([])
    expect(response.body.lists).toEqual([])
  })

  it('rejects 17 words with NAME_SEARCH_TOO_LONG in MCP tools', async () => {
    expect(MCP_DOMAIN_ERROR_CODES.has('NAME_SEARCH_TOO_LONG')).toBe(true)
    const expected = expect.objectContaining({
      status: 422,
      code: 'NAME_SEARCH_TOO_LONG',
      limit: 16,
    })
    await expect(searchTopicsTool.function(user)({ q: words(17) })).rejects.toMatchObject(expected)
    await expect(searchRssFeedsTool.function(user)({ q: words(17) })).rejects.toMatchObject(
      expected,
    )
    await expect(searchCommunitiesTool.function(user)({ q: words(17) })).rejects.toMatchObject(
      expected,
    )
  })
})
