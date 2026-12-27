import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { backgroundCpu } from '@queues/background-cpu/queues'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createRandomString,
  createTestPost,
  createTestTopic,
  createTestUser,
  insertTestBlock,
  insertTestCommunity,
  insertTestMute,
  readAllQueueJobs,
  insertTestRssFeed,
  insertTestRssFeedItem,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import {
  createTestRedirectUrl,
  insertTestUrl,
  insertTestUrlDirect,
} from '@voucha/test-helpers/entities/urls'
import { softDeleteTestRssFeedItem } from '@voucha/test-helpers/entities/url-ranking'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { deleteTestPost } from '@voucha/test-helpers/entities/posts'
import { insertHackerNewsRelatedUrlsForTest } from '@voucha/test-helpers/hacker-news-related-urls'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { resolvePastedUrl } from '@services/search-params/pasted-url'
import { getUrlByAny } from '@services/urls/get'

async function article() {
  const user = await createTestUser()
  const topic = await createTestTopic({ user })
  const feed = await insertTestRssFeed({ topicId: topic.id, title: 'Search feed' })
  // A domain of its own. The lookup also reads each parent domain from the cache, and another test
  // that registers a shared one, such as example.com, evicts it and blocks its refill for a minute.
  const slug = createRandomString(12).toLowerCase()
  const url = await insertTestUrlDirect(null, `https://news-${slug}.test/${slug}`)
  const id = await insertTestRssFeedItem({
    rssFeedId: feed,
    urlId: url!.id,
    guid: slug,
    itemData: { title: `Article ${slug}` },
    contentSha256: createHash('sha256').update(slug).digest(),
  })
  return { user, item: { id, urlId: url!.id }, href: url!.url }
}

describe('Pasted URL search', () => {
  it.each(['known', 'unknown'])(
    'keeps website text searchable in topics when the URL is %s',
    async state => {
      const hostname = `site-${createRandomString(12).toLowerCase()}.example.com`
      const q = `https://${hostname}`
      const topic = await createTestTopic({ name: `Example (${q})`, hostname })
      if (state === 'known') await insertTestUrlDirect(null, q)
      expect(Boolean(await getUrlByAny(q))).toBe(state === 'known')
      const request = createRequest()
      const baseline = await request.get('/api/v1/topics').query({ q }).expect(200)
      expect(baseline.body.results).toContainEqual(expect.objectContaining({ id: topic.id }))
      const result = await request.get('/api/v1/search').query({ q }).expect(200)
      expect(result.body.topics).toContainEqual(expect.objectContaining({ id: topic.id }))
      expect(result.body.news).toEqual([])
      expect(result.body.posts).toEqual([])
    },
  )

  it('finds news, links and related discussions through both addresses and pages posts', async () => {
    const { user, item, href } = await article()
    const { urlString } = await createTestRedirectUrl({ canonicalUrlId: item.urlId })
    const redirect = await getUrlByAny(urlString)
    const link = await createTestPost({ user, post_type: 'link', url_id: redirect!.id })
    const discussion = await createTestPost({ user })
    await insertHackerNewsRelatedUrlsForTest(discussion.id, user.id, [{ urlId: item.urlId, up: 1 }])
    const request = createRequest()
    using fetchSpy = vi.spyOn(globalThis, 'fetch')
    const result = await request.get('/api/v1/search').query({ q: href }).expect(200)
    expect(result.body.news).toEqual([expect.objectContaining({ id: item.id, url: href })])
    expect(result.body.posts.map((post: { id: string }) => post.id)).toEqual([
      discussion.id,
      link.id,
    ])
    const q = `  ${urlString.replace('https:', 'http:')}?utm_source=test#section  `
    const first = await request.get('/api/v1/search').query({ q, limit: 1 }).expect(200)
    expect(first.body.news).toEqual(result.body.news)
    expect(first.body.posts).toEqual([result.body.posts[0]])
    expect(first.body.posts_page_info.has_next_page).toBe(true)
    const next = await request
      .get('/api/v1/search')
      .query({ q, limit: 1, after: first.body.posts_page_info.end_cursor })
      .expect(200)
    expect(next.body.posts).toEqual([result.body.posts[1]])
    const news = await request.get('/api/v1/rss-feed-items').query({ q }).expect(200)
    expect(news.body.results).toEqual([expect.objectContaining({ id: item.id })])
    const posts = await request.get('/api/v1/posts').query({ q }).expect(200)
    expect(posts.body.results).toEqual([
      expect.objectContaining({ id: discussion.id }),
      expect.objectContaining({ id: link.id }),
    ])
    const jobs = await readAllQueueJobs(backgroundCpu)
    for (const id of [item.urlId, redirect!.id]) {
      expect(jobs).not.toContainEqual(
        expect.objectContaining({ data: expect.objectContaining({ url_id: id }) }),
      )
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('leaves unknown addresses unregistered and returns no news or posts', async () => {
    const q = `https://example.com/${createRandomString(18)}`
    const request = createRequest()
    using fetchSpy = vi.spyOn(globalThis, 'fetch')
    const result = await request.get('/api/v1/search').query({ q }).expect(200)
    expect(result.body.news).toEqual([])
    expect(result.body.posts).toEqual([])
    expect(result.body.posts_page_info).toEqual({
      start_cursor: null,
      end_cursor: null,
      has_next_page: false,
    })
    for (const path of ['/api/v1/posts', '/api/v1/rss-feed-items']) {
      const response = await request.get(path).query({ q }).expect(200)
      expect(response.body.results).toEqual([])
    }
    expect(await getUrlByAny(q)).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('returns no news or posts for an address on a blocked website', async () => {
    const hostname = `blocked-${createRandomString(12).toLowerCase()}.example.com`
    const hostnameId = await insertTestUrlHostname({ hostname, is_blocked: true })
    const q = `https://${hostname}/article`
    const url_id = await insertTestUrl({ url: q, hostnameId })
    const user = await createTestUser()
    const link = await createTestPost({ user, post_type: 'link', url_id })
    const request = createRequest()
    const result = await request.get('/api/v1/search').query({ q }).expect(200)
    expect(result.body.posts).not.toContainEqual(expect.objectContaining({ id: link.id }))
    const posts = await request.get('/api/v1/posts').query({ q }).expect(200)
    expect(posts.body.results).toEqual([])
  })

  it('reads a repeated address from the cache', async () => {
    const { item, href } = await article()
    const lookup = async () => {
      let id: string | undefined
      const queries = await captureScopedTestQueries(() =>
        settleCacheFills(async () => {
          id = (await resolvePastedUrl(href, { text_search_query: href }))?.pasted_url_id
        }),
      )
      return { id, reads: queries.length }
    }
    const first = await lookup()
    expect(first.id).toBe(item.urlId)
    expect(first.reads).toBeGreaterThan(0)
    expect(await lookup()).toEqual({ id: item.urlId, reads: 0 })
  })

  it('keeps mixed text out of URL lookup', async () => {
    const { href } = await article()
    const response = await createRequest()
      .get('/api/v1/search')
      .query({ q: `${href} ${createRandomString(16)}` })
      .expect(200)
    expect(response.body.news).toEqual([])
  })

  it('hides deleted news and posts, private communities and blocked or muted authors', async () => {
    const { user, item, href } = await article()
    const viewer = await createTestUser()
    const muted = await createTestUser()
    const blocked = await createTestUser()
    const community = await insertTestCommunity({ createdById: user.id, visibility: 'private' })
    const options = { post_type: 'link' as const, url_id: item.urlId }
    const visible = await createTestPost({ ...options, user })
    const deleted = await createTestPost({ ...options, user })
    await deleteTestPost(deleted.id)
    await softDeleteTestRssFeedItem(item.id)
    await createTestPost({ ...options, user, community_id: community.id })
    await createTestPost({ ...options, user: muted })
    await createTestPost({ ...options, user: blocked })
    await insertTestMute(viewer.id, muted.id)
    await insertTestBlock(viewer.id, blocked.id)
    const request = createRequest()
    await request.authenticateAs(viewer)
    const result = await request.get('/api/v1/search').query({ q: href, limit: 10 }).expect(200)
    expect(result.body.news).toEqual([])
    expect(result.body.posts).toEqual([expect.objectContaining({ id: visible.id })])
  })
})
