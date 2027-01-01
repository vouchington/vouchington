import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { parseFeedDocument } from '@vouchington/rss-parser'
import type CrawlerRss from '@services/crawler-rss'
import type { checkRssFeedCrawlable } from '../fetch-robots-check.mts'
import { fetchRssFeed } from '../fetch.mts'
import { createRssFeed } from '../create.mts'
import { updateRssFeedById } from '../update.mts'
import { getLatestRssFeedCrawlForFeedWithOptions } from '../crawls.mts'
import { insertTestRssFeedCrawl } from '@voucha/test-helpers/entities/rss-feed-crawls'
import { searchRssFeedItems } from '@services/rss-feed-items/search'
import * as contentAnalysisEnqueues from '@queues/content-analysis/enqueues'
import { createTestTopic, updateRssFeedTiming, WEB_PROVENANCE } from '@voucha/test-helpers'

const mockCrawlerRss = vi.fn<typeof CrawlerRss>()
const mockCheckRssFeedCrawlable = vi.fn<typeof checkRssFeedCrawlable>()

function createMockFeedFixture(label = Math.random().toString(36).slice(2, 15)) {
  const xml = `<rss version="2.0"><channel><title>Mock ${label}</title><item><link>https://example.com/item-${label}</link><guid>guid-${label}</guid><title>Item ${label}</title></item></channel></rss>`
  return [
    parseFeedDocument(Buffer.from(xml)).feed,
    createHash('sha256').update(xml).digest(),
  ] as const
}

function fetchRssFeedForTest(...args: Parameters<typeof fetchRssFeed>) {
  const [rssFeedId, ttl, overrideUrl, hopCount, dependencies] = args
  return fetchRssFeed(rssFeedId, ttl, overrideUrl, hopCount, {
    crawlerRss: mockCrawlerRss,
    checkRssFeedCrawlable: mockCheckRssFeedCrawlable,
    ...dependencies,
  })
}

describe('fetch.conditional-get', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCheckRssFeedCrawlable.mockResolvedValue(true)
  })

  it('getLatestRssFeedCrawlForFeedWithOptions ignores sha256-only crawls that cannot replay a body', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTestTopic({
      name: `Topic sha256-only ${random}`,
      slug: `topic-sha256-only-${random}`,
      hostname: `fetch-sha256-only-${random}.example.com`,
    })
    const feed = await createRssFeed({
      provenance: WEB_PROVENANCE,
      skipRemoteValidation: true,
      rss_feed_url: `https://example.com/sha256-only-${random}.xml`,
      topic_id: topic.id,
      title: `Feed sha256-only ${random}`,
    })
    const [, fixtureContentSha256] = createMockFeedFixture(`sha256-only-${random}`)
    await insertTestRssFeedCrawl({
      rssFeedId: feed.id,
      responseCode: 200,
      feedDataSha256: fixtureContentSha256,
    })

    await expect(
      getLatestRssFeedCrawlForFeedWithOptions(feed.id, { includeFeedData: true }),
    ).resolves.toBeNull()
  })

  it('getLatestRssFeedCrawlForFeedWithOptions returns newest complete crawl past same-feed failures and other feeds', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const [topicA, topicB] = await Promise.all([
      createTestTopic({
        name: `Topic latest A ${random}`,
        slug: `topic-latest-a-${random}`,
        hostname: `fetch-latest-a-${random}.example.com`,
      }),
      createTestTopic({
        name: `Topic latest B ${random}`,
        slug: `topic-latest-b-${random}`,
        hostname: `fetch-latest-b-${random}.example.com`,
      }),
    ])
    const [feedA, feedB] = await Promise.all([
      createRssFeed({
        provenance: WEB_PROVENANCE,
        skipRemoteValidation: true,
        rss_feed_url: `https://example.com/latest-a-${random}.xml`,
        topic_id: topicA.id,
        title: `Feed latest A ${random}`,
      }),
      createRssFeed({
        provenance: WEB_PROVENANCE,
        skipRemoteValidation: true,
        rss_feed_url: `https://example.com/latest-b-${random}.xml`,
        topic_id: topicB.id,
        title: `Feed latest B ${random}`,
      }),
    ])
    const [olderFeed, olderSha] = createMockFeedFixture(`older-${random}`)
    const [newestFeed, newestSha] = createMockFeedFixture(`newest-${random}`)
    const [otherFeed, otherSha] = createMockFeedFixture(`other-${random}`)
    await insertTestRssFeedCrawl({
      rssFeedId: feedA.id,
      responseCode: 200,
      feedData: olderFeed,
      feedDataSha256: olderSha,
    })
    await insertTestRssFeedCrawl({
      rssFeedId: feedA.id,
      responseCode: 200,
      feedData: newestFeed,
      feedDataSha256: newestSha,
    })
    await insertTestRssFeedCrawl({
      rssFeedId: feedA.id,
      responseCode: 503,
    })
    await insertTestRssFeedCrawl({
      rssFeedId: feedA.id,
      responseCode: 304,
    })
    await insertTestRssFeedCrawl({
      rssFeedId: feedB.id,
      responseCode: 200,
      feedData: otherFeed,
      feedDataSha256: otherSha,
    })

    const [summary, payload] = await Promise.all([
      getLatestRssFeedCrawlForFeedWithOptions(feedA.id, { includeFeedData: false }),
      getLatestRssFeedCrawlForFeedWithOptions(feedA.id, { includeFeedData: true }),
    ])
    expect(summary).toEqual({ feed_data: null, feed_data_sha256: newestSha })
    expect(payload).toEqual({ feed_data: newestFeed, feed_data_sha256: newestSha })
  })

  it('fetchRssFeed withholds validators and stores items when the crawl body is gone', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTestTopic({
      name: `Topic stale 304 ${random}`,
      slug: `topic-stale-304-${random}`,
      hostname: `fetch-stale-304-${random}.example.com`,
    })
    const feed = await createRssFeed({
      provenance: WEB_PROVENANCE,
      skipRemoteValidation: true,
      rss_feed_url: `https://example.com/stale-304-${random}.xml`,
      topic_id: topic.id,
      title: `Feed stale 304 ${random}`,
    })
    await updateRssFeedById(feed.id, {
      is_enabled: true,
      etag: '"stale-etag"',
      last_modified_at: new Date('2024-01-01T00:00:00.000Z'),
    })
    await updateRssFeedTiming(feed.id, new Date('2020-01-01T00:00:00.000Z'))
    const [fixtureFeed, fixtureContentSha256] = createMockFeedFixture(`stale-304-${random}`)
    mockCrawlerRss.mockImplementation(async (_url, requestOptions) => {
      if (
        requestOptions?.headers?.['If-None-Match'] ||
        requestOptions?.headers?.['If-Modified-Since']
      ) {
        return {
          responseCode: 304,
          feed: null,
          contentSha256: null,
          headers: { etag: null, lastModified: null, link: null },
        }
      }
      return {
        responseCode: 200,
        feed: fixtureFeed,
        contentSha256: fixtureContentSha256,
        headers: { etag: '"fresh-etag"', lastModified: null, link: null },
      }
    })

    const result = await fetchRssFeedForTest(feed.id)
    const items = await searchRssFeedItems({ rss_feed_ids: [feed.id], limit: 10 })

    expect(mockCrawlerRss.mock.calls[0]?.[1]?.headers).toEqual({})
    expect(result).toHaveLength(1)
    expect(items.results).toHaveLength(1)
  })

  it('fetchRssFeed still sends validators when a replayable crawl body remains', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTestTopic({
      name: `Topic replay 304 ${random}`,
      slug: `topic-replay-304-${random}`,
      hostname: `fetch-replay-304-${random}.example.com`,
    })
    const feed = await createRssFeed({
      provenance: WEB_PROVENANCE,
      skipRemoteValidation: true,
      rss_feed_url: `https://example.com/replay-304-${random}.xml`,
      topic_id: topic.id,
      title: `Feed replay 304 ${random}`,
    })
    await updateRssFeedById(feed.id, {
      is_enabled: true,
      etag: '"fresh-etag"',
    })
    await updateRssFeedTiming(feed.id, new Date('2020-01-01T00:00:00.000Z'))
    const [fixtureFeed, fixtureContentSha256] = createMockFeedFixture(`replay-304-${random}`)
    await insertTestRssFeedCrawl({
      rssFeedId: feed.id,
      responseCode: 200,
      feedData: fixtureFeed,
      feedDataSha256: fixtureContentSha256,
    })
    mockCrawlerRss.mockResolvedValueOnce({
      responseCode: 304,
      feed: null,
      contentSha256: null,
      headers: { etag: null, lastModified: null, link: null },
    })

    const result = await fetchRssFeedForTest(feed.id)

    expect(mockCrawlerRss.mock.calls[0]?.[1]?.headers).toEqual({
      'If-None-Match': '"fresh-etag"',
    })
    expect(result).toEqual([])
  })

  it('fetchRssFeed queues an unchanged item once when the feed language changes', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTestTopic({
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
      hostname: `fetch-language-${random}.example.com`,
    })
    const feed = await createRssFeed({
      provenance: WEB_PROVENANCE,
      skipRemoteValidation: true,
      rss_feed_url: `https://example.com/language-${random}.xml`,
      topic_id: topic.id,
      title: `Language Feed ${random}`,
    })
    await updateRssFeedById(feed.id, { is_enabled: true, discoverable: true })
    const xmlFor = (language: string) =>
      `<rss version="2.0"><channel><title>Language ${random}</title><language>${language}</language><item><link>https://example.com/language-item-${random}</link><guid>language-${random}</guid><title>Item</title></item></channel></rss>`
    const respond = (xml: string) =>
      mockCrawlerRss.mockResolvedValueOnce({
        responseCode: 200,
        feed: parseFeedDocument(Buffer.from(xml)).feed,
        contentSha256: createHash('sha256').update(xml).digest(),
        headers: { etag: null, lastModified: null, link: null },
      })
    respond(xmlFor('en'))
    const [created] = await fetchRssFeedForTest(feed.id, 0)
    const spy = vi.spyOn(contentAnalysisEnqueues, 'enqueueRssFeedItemsLanguageDetection')

    respond(xmlFor('fr'))
    await fetchRssFeedForTest(feed.id, 0)

    expect(spy).toHaveBeenCalledOnce()
    expect(spy).toHaveBeenCalledWith([[created.id]])
    spy.mockRestore()
  })
})
