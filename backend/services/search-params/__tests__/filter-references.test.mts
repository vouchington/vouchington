import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestUrlHostname } from '@voucha/test-helpers'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { insertTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { insertTestUrl } from '@voucha/test-helpers/entities/urls'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { parsePostsSearchParams } from '../parse-posts.mts'
import { parseRssFeedItemsSearchParams } from '../parse-rss-feed-items.mts'

describe('search filter references', () => {
  it('resolves every filter of an entity type in one statement', async () => {
    const author = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const topicIds = await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map(letter =>
        insertTestTopic({
          createdById: author.id,
          name: `Filter ${letter} ${suffix}`,
          slug: `filter-${letter}-${suffix}`,
        }),
      ),
    )
    const postSlug = `filter-post-${suffix}`
    const postId = await insertTestPost({
      title: `Filter post ${suffix}`,
      slug: postSlug,
      createdById: author.id,
      markdown: 'Filter post.',
    })
    const hostname = `filter-${suffix}.example.com`
    const hostnameId = await insertTestUrlHostname({ hostname })
    const url = `https://${hostname}/page`
    const urlId = await insertTestUrl({ url, hostnameId })

    let parsed: Awaited<ReturnType<typeof parsePostsSearchParams>> | undefined
    const queries = await captureScopedTestQueries(async () => {
      parsed = await parsePostsSearchParams({
        creator: author.username!,
        url,
        similar_post: postSlug,
        similar_topic: `filter-a-${suffix}`,
        review_topic: `filter-b-${suffix}`,
        data_point_topic: `filter-c-${suffix}`,
        topics: `filter-d-${suffix}`,
        categories: `filter-e-${suffix}`,
      })
    })

    expect(parsed?.shouldReturnEmpty).toBe(false)
    expect(parsed?.searchOptions).toMatchObject({
      user_id: author.id,
      url_id: urlId,
      similar_post_id: postId,
      similar_topic_id: topicIds[0],
      review_topic_ids: [topicIds[1]],
      data_point_topic_ids: [topicIds[2]],
      universal_topic_ids: [topicIds[3]],
      related_topic_ids: [topicIds[4]],
    })
    for (const lookup of [
      'getUsersByReferenceBatch',
      'getUrlsByReferenceBatch',
      'getPostsByAnyBatch',
      'getTopicsByReferenceBatch',
    ]) {
      expect(queries.filter(query => query.text.includes(`/* ${lookup} */`))).toHaveLength(1)
    }
  })

  it('answers 422 for a malformed reference and an empty page for an unknown one', async () => {
    await expect(parsePostsSearchParams({ creator: 'not a username!' })).rejects.toMatchObject({
      status: 422,
    })
    await expect(parsePostsSearchParams({ similar_post: 'not a slug!' })).rejects.toMatchObject({
      status: 422,
    })
    const unknown = await parsePostsSearchParams({
      similar_post: `missing-post-${crypto.randomUUID()}`,
    })
    expect(unknown.shouldReturnEmpty).toBe(true)
  })

  it('resolves an rss_feed filter given a feed URL', async () => {
    const author = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const topicId = await insertTestTopic({
      createdById: author.id,
      name: `Feed filter ${suffix}`,
      slug: `feed-filter-${suffix}`,
    })
    const rssFeedUrl = `https://feed-filter-${suffix}.example.com/feed.xml`
    const feedId = await insertTestRssFeed({ topicId, title: `Feed ${suffix}`, rssFeedUrl })
    const otherTopicId = await insertTestTopic({
      createdById: author.id,
      name: `Other feed filter ${suffix}`,
      slug: `other-feed-filter-${suffix}`,
    })
    const otherFeedId = await insertTestRssFeed({
      topicId: otherTopicId,
      title: `Other feed ${suffix}`,
      rssFeedUrl: `https://other-${suffix}.example.com/feed.xml`,
    })

    const parsed = await parseRssFeedItemsSearchParams({
      rss_feeds: `${rssFeedUrl},${otherFeedId}`,
    })
    expect(parsed.shouldReturnEmpty).toBe(false)
    expect(parsed.searchOptions.rss_feed_ids).toEqual([feedId, otherFeedId])

    const unknown = await parseRssFeedItemsSearchParams({
      rss_feed: `https://missing-${suffix}.example.com/feed.xml`,
    })
    expect(unknown.shouldReturnEmpty).toBe(true)
    await expect(parseRssFeedItemsSearchParams({ rss_feed: 'not a feed' })).rejects.toMatchObject({
      status: 422,
    })
  })
})
