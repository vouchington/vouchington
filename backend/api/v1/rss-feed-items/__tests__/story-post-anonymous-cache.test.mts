import { getRssFeedItemByIdCachedBatch } from '@services/entity-fetch'
import { insertTestCrawl } from '@voucha/test-helpers/entities/crawls'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  insertHackerNewsReferencesForTest,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestPost,
  insertTestStory,
  setTestItemStoryId,
} from '@voucha/test-helpers'
import { createPostStory } from '@services/stories/update'
import { makeTestPostPrivate } from '@voucha/test-helpers/post-write-context'
import { caches } from '@services/entity-cache/caches'
import { withPostgresPoolQueryFailureForTest } from '@voucha/test-helpers/postgres-pool-query-failure'
import { isolateAnonymousCache } from '@voucha/test-helpers/api/capture-route-queries'
import { countCapturedQueriesByAnnotation } from '@voucha/test-helpers/query-capture'

describe('anonymous story post mapping routes', () => {
  it('serves warm RSS items and community news from cached story visibility and coherent bodies', async () => {
    const author = await createTestUser()
    const topic = await createTestTopic()
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const item = await createTestRssFeedItemWithUrl(feedId)
    const story = await insertTestStory({ title: 'Cached story mapping' })
    await setTestItemStoryId(item.id, story.id)
    const peer = await createTestRssFeedItemWithUrl(
      await createTestRssFeedWithTiming((await createTestTopic()).id),
    )
    await setTestItemStoryId(peer.id, story.id)
    const [feedItem] = await getRssFeedItemByIdCachedBatch([item.id])
    const urlId = feedItem!.url!.id
    await insertTestCrawl({
      urlId,
      statusCode: 200,
      markdown: 'Cached preview',
      metaTags: { 'og:title': 'Cached embed' },
    })
    await insertHackerNewsReferencesForTest({ url_id: urlId, story_count: 2, comment_count: 3 })
    const postId = await insertTestPost({
      title: 'Cached story post',
      slug: `cached-story-post-${crypto.randomUUID()}`,
      createdById: author.id,
      markdown: '',
      postType: 'story',
    })
    await createPostStory(postId, story.id, author.id)
    const community = await insertTestCommunity({ createdById: author.id, visibility: 'public' })
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'rss_feed',
      entityId: feedId,
      addedById: author.id,
    })
    using anonymous = isolateAnonymousCache()
    const request = createRequest()
    const feedPath = `/api/v1/rss-feed-items?rss_feeds=${feedId}`
    const newsPath = `/api/v1/communities/${community.slug}/news`
    const {
      cold: { response: firstFeed, queries: feedQueries },
      warm: feed,
    } = await anonymous.captureRoutePair(feedPath)
    const {
      cold: { response: firstNews, queries: newsQueries },
      warm: news,
    } = await anonymous.captureRoutePair(newsPath)
    expect(countCapturedQueriesByAnnotation(feedQueries, 'searchRssFeedItems')).toBeGreaterThan(0)
    expect(countCapturedQueriesByAnnotation(newsQueries, 'getRssFeedItemFeedIds')).toBeGreaterThan(
      0,
    )
    for (const response of [firstFeed, feed.response, firstNews, news.response]) {
      expect(response.body.stories[story.id]).toMatchObject({
        id: story.id,
        title: 'Cached story mapping',
      })
      expect(response.body.story_member_pages[story.id].item_ids).toEqual([peer.id])
      expect(response.body.rss_feed_item_embeds[item.id].title).toBe('Cached embed')
      expect(response.body.rss_feed_item_hacker_news_references[item.id]).toEqual({
        story_count: 2,
        comment_count: 3,
      })
      expect(response.body.story_post_ids[story.id]).toBe(postId)
    }
    expect(firstNews.body.posts[postId]?.privacy).toBe('public')

    const coldQueries = [...feedQueries, ...newsQueries]
    const queries = [...feed.queries, ...news.queries]
    for (const annotation of [
      'searchRssFeedItems',
      'getRssFeedItemFeedIds',
      'getVisiblePostStoryIdsByStoryIds',
      'getStoryMemberPagesBatch',
      'getStoriesByIdBatch',
      'getRssFeedItemEmbedsByItems',
      'getHackerNewsRoots',
      'getHackerNewsState',
      'getPostIdsByUrlIds',
    ]) {
      expect(countCapturedQueriesByAnnotation(coldQueries, annotation)).toBeGreaterThan(0)
      expect(countCapturedQueriesByAnnotation(queries, annotation)).toBe(0)
    }

    await makeTestPostPrivate(postId)
    await caches.posts.invalidateCacheGetByAny(postId)
    const after = await request.get(newsPath).expect(200)
    expect(after.body.posts[postId]?.privacy).not.toBe('private')
  })

  it('returns an uncacheable 500 when the discussion post lookup fails on RSS items', async () => {
    const feedId = await createTestRssFeedWithTiming((await createTestTopic()).id)
    const item = await createTestRssFeedItemWithUrl(feedId)
    const story = await insertTestStory({ title: 'Failed story mapping' })
    await setTestItemStoryId(item.id, story.id)

    // The fault targets one request ID, which only a request with a verified device carries.
    const request = createRequest()
    await request.patch('/api/v1/session').send({}).expect(200)
    const requestId = crypto.randomUUID()
    const { result } = await withPostgresPoolQueryFailureForTest(
      '/* getVisiblePostStoryIdsByStoryIds */',
      () =>
        request.get(`/api/v1/rss-feed-items?rss_feeds=${feedId}`).set('x-request-id', requestId),
      { requestId },
    )

    expect(result.status).toBe(500)
    expect(result.headers['cache-control']).toBe('private, no-store')
  })
})
