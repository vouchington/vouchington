import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseFeedDocument } from '@vouchington/rss-parser'
import type CrawlerRss from '@services/crawler-rss'
import { upsertUrlHostnames } from '@services/urls-hostnames'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import { createTestTopic, updateUrlHostnameBlocked, WEB_PROVENANCE } from '@voucha/test-helpers'
import { withPostgresPoolQueryFailureForTest } from '@voucha/test-helpers/postgres-pool-query-failure'
import { isUrlBlocklistBloomFilterEnabled } from '@services/urls-domains-blacklist/bloom-filter'
import { sentryCaptureExceptionMock } from '../../../test-helpers/vitest.setup.sentry-mock.mts'
import type { checkRssFeedCrawlable } from '../fetch-robots-check.mts'
import { fetchRssFeed } from '../fetch.mts'
import { createRssFeed } from '../create.mts'
import { getRssFeedById } from '../get.mts'
import { getRssFeedByIdToFetch } from '../get-by-id-to-fetch.mts'
import { updateRssFeedById } from '../update.mts'

const mockXml = Buffer.from(
  '<rss version="2.0"><channel><title>Redirect Hop Feed</title><item><link>https://example.com/hop-item-1</link><guid>hop-guid-1</guid><title>Item 1</title></item></channel></rss>',
  'utf8',
)
const mockContentSha256 = createHash('sha256').update(mockXml).digest()
const mockFeed = parseFeedDocument(mockXml).feed

const mockCrawlerRss = vi.fn<typeof CrawlerRss>()
const mockCheckRssFeedCrawlable = vi.fn<typeof checkRssFeedCrawlable>()

function fetchRssFeedForTest(rssFeedId: string, ttl = 0) {
  return fetchRssFeed(rssFeedId, ttl, null, 0, {
    crawlerRss: mockCrawlerRss,
    checkRssFeedCrawlable: mockCheckRssFeedCrawlable,
  })
}

function redirectResult(responseCode: number, location: string, isPermanent: boolean) {
  return {
    responseCode,
    feed: null,
    contentSha256: null,
    headers: { etag: null, lastModified: null, link: null },
    redirect: { location, isPermanent },
  }
}

function okFeedResult() {
  return {
    responseCode: 200,
    feed: mockFeed,
    contentSha256: mockContentSha256,
    headers: { etag: null, lastModified: null, link: null },
  }
}

function randomToken() {
  return Math.random().toString(36).slice(2, 12)
}

async function makeFeed(suffix: string, hostnameOverride?: string) {
  const random = randomToken()
  const hostname = hostnameOverride ?? `redir-hop-${suffix}-${random}.example.com`
  const feedUrl = `https://${hostname}/feed.xml`
  const topic = await createTestTopic({
    name: `Redirect Hop Test ${suffix} ${random}`,
    slug: `redir-hop-${suffix}-${random}`,
    hostname,
  })
  const feed = await createRssFeed({
    provenance: WEB_PROVENANCE,
    skipRemoteValidation: true,
    rss_feed_url: feedUrl,
    topic_id: topic.id,
    title: `Redirect Hop Feed ${suffix} ${random}`,
  })
  await updateRssFeedById(feed.id, { is_enabled: true })
  return { ...feed, feedUrl, hostname }
}

describe('fetch.redirect-hops', () => {
  beforeEach(() => {
    mockCrawlerRss.mockReset()
    mockCheckRssFeedCrawlable.mockReset()
    sentryCaptureExceptionMock.mockClear()
    mockCheckRssFeedCrawlable.mockResolvedValue(true)
  })

  it('resolves hop-2+ relative Location against the current temporary-redirect URL, not rssFeed.url', async () => {
    const feed = await makeFeed('rel-tmp')
    const cdnHost = `cdn-rel-tmp-${randomToken()}.example.com`
    const hop2Url = `https://${cdnHost}/sub/feed.xml`
    const hop3Url = `https://${cdnHost}/v2/feed.xml`

    mockCrawlerRss
      .mockResolvedValueOnce(redirectResult(302, hop2Url, false))
      .mockResolvedValueOnce(redirectResult(302, '/v2/feed.xml', false))
      .mockResolvedValueOnce(okFeedResult())

    const items = await fetchRssFeedForTest(feed.id)

    expect(items).toHaveLength(1)
    expect(mockCrawlerRss.mock.calls.map(call => call[0])).toEqual([feed.feedUrl, hop2Url, hop3Url])
    const updatedFeed = await getRssFeedById(feed.id)
    expect(updatedFeed?.rss_feed_url.url).toBe(feed.feedUrl)
  })

  it('resolves hop-2+ relative permanent redirect against the current hop URL before updating the feed', async () => {
    const feed = await makeFeed('rel-perm')
    const cdnHost = `cdn-rel-perm-${randomToken()}.example.com`
    const hop2Url = `https://${cdnHost}/sub/feed.xml`
    const hop3Url = `https://${cdnHost}/sub/v2/feed.xml`

    mockCrawlerRss
      .mockResolvedValueOnce(redirectResult(302, hop2Url, false))
      .mockResolvedValueOnce(redirectResult(301, 'v2/feed.xml', true))
      .mockResolvedValueOnce(okFeedResult())

    await fetchRssFeedForTest(feed.id)

    expect(mockCrawlerRss.mock.calls.map(call => call[0])).toEqual([feed.feedUrl, hop2Url, hop3Url])
    const updatedFeed = await getRssFeedById(feed.id)
    expect(updatedFeed?.rss_feed_url.url).toBe(hop3Url)
  })

  it('stops immediately on hop-2+ self-redirect without hitting MAX_REDIRECT_HOPS or reporting to Sentry', async () => {
    const feed = await makeFeed('self-hop2')
    const hop2Url = `https://self-hop2-${randomToken()}.example.com/feed.xml`

    mockCrawlerRss
      .mockResolvedValueOnce(redirectResult(302, hop2Url, false))
      .mockResolvedValue(redirectResult(302, hop2Url, false))

    await expect(fetchRssFeedForTest(feed.id)).resolves.toEqual([])
    expect(mockCrawlerRss).toHaveBeenCalledTimes(2)
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })

  it('stops immediately on multi-hop temporary redirect cycle', async () => {
    const tmpFeed = await makeFeed('cycle-tmp')
    const hopB = `https://cycle-b-${randomToken()}.example.com/feed.xml`
    const hopC = `https://cycle-c-${randomToken()}.example.com/feed.xml`

    mockCrawlerRss
      .mockResolvedValueOnce(redirectResult(302, hopB, false))
      .mockResolvedValueOnce(redirectResult(302, hopC, false))
      .mockResolvedValue(redirectResult(302, hopB, false))

    await expect(fetchRssFeedForTest(tmpFeed.id)).resolves.toEqual([])
    expect(mockCrawlerRss).toHaveBeenCalledTimes(3)
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })

  it('stops immediately on permanent redirect cycle without flipping the feed URL back', async () => {
    const permFeed = await makeFeed('cycle-perm')
    const permB = `https://cycle-perm-b-${randomToken()}.example.com/feed.xml`

    mockCrawlerRss
      .mockResolvedValueOnce(redirectResult(301, permB, true))
      .mockResolvedValueOnce(redirectResult(301, permFeed.feedUrl, true))
      .mockResolvedValue(redirectResult(301, permB, true))

    await expect(fetchRssFeedForTest(permFeed.id)).resolves.toEqual([])
    expect(mockCrawlerRss).toHaveBeenCalledTimes(2)
    const updatedPerm = await getRssFeedById(permFeed.id)
    expect(updatedPerm?.rss_feed_url.url).toBe(permB)
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })

  it('skips cross-host temporary redirect when the target hostname is not crawlable', async () => {
    const feed = await makeFeed('uncrawlable-target')
    const targetHostname = `uncrawlable-target-${randomToken()}.example.com`
    const targetUrl = `https://${targetHostname}/feed.xml`
    const hostnameMap = await upsertUrlHostnames(null, [targetHostname])
    await updateUrlHostname(hostnameMap.get(targetHostname)!, { is_crawlable: false })

    mockCrawlerRss
      .mockResolvedValueOnce(redirectResult(302, targetUrl, false))
      .mockResolvedValueOnce(okFeedResult())

    await expect(fetchRssFeedForTest(feed.id)).resolves.toEqual([])
    expect(mockCrawlerRss).toHaveBeenCalledTimes(1)
    expect(mockCheckRssFeedCrawlable).toHaveBeenCalledTimes(1)
    const fetchRow = await getRssFeedByIdToFetch(feed.id, { ttl: 0, readOnly: false })
    expect(fetchRow?.last_fetch_failed_at).not.toBeNull()
  })

  it('skips the feed and stamps last_fetch_failed_at when Web Risk returns 400', async () => {
    const parentHostname = `web-risk-parent-${randomToken()}.example.com`
    const feed = await makeFeed('web-risk-400', `sub.${parentHostname}`)
    const parentMap = await upsertUrlHostnames(null, [parentHostname])
    await updateUrlHostnameBlocked(parentMap.get(parentHostname)!, true)

    await expect(fetchRssFeedForTest(feed.id)).resolves.toEqual([])
    expect(mockCrawlerRss).not.toHaveBeenCalled()
    expect(mockCheckRssFeedCrawlable).not.toHaveBeenCalled()
    const fetchRow = await getRssFeedByIdToFetch(feed.id, { ttl: 0, readOnly: false })
    expect(fetchRow?.last_fetch_failed_at).not.toBeNull()
  })

  it('rethrows non-400 errors from Web Risk during preflight', async () => {
    const feed = await makeFeed('web-risk-err')
    const policyQueryMarker = isUrlBlocklistBloomFilterEnabled()
      ? '/* getLocalHostnamePolicies */'
      : '/* getFullHostnamePolicies */'

    const { result, error } = await withPostgresPoolQueryFailureForTest(policyQueryMarker, () =>
      fetchRssFeedForTest(feed.id).catch((err: unknown) => err),
    )

    expect(error).toMatchObject({ code: '25P02' })
    expect(result).toBe(error)
    expect(mockCrawlerRss).not.toHaveBeenCalled()
    expect(mockCheckRssFeedCrawlable).not.toHaveBeenCalled()
  })

  it('follows temporary redirect to a tracking-param variant and stores items', async () => {
    const feed = await makeFeed('utm-tmp')
    const redirectUrl = `${feed.feedUrl}?utm_source=x`

    mockCrawlerRss
      .mockResolvedValueOnce(redirectResult(302, redirectUrl, false))
      .mockResolvedValueOnce(okFeedResult())

    const items = await fetchRssFeedForTest(feed.id)

    expect(items).toHaveLength(1)
    expect(mockCrawlerRss.mock.calls.map(call => call[0])).toEqual([feed.feedUrl, redirectUrl])
    const updatedFeed = await getRssFeedById(feed.id)
    expect(updatedFeed?.rss_feed_url.url).toBe(feed.feedUrl)
  })

  it('follows permanent redirect to a tracking-param variant without self-canonicalizing', async () => {
    const feed = await makeFeed('utm-perm')
    const redirectUrl = `${feed.feedUrl}?utm_source=x`

    mockCrawlerRss
      .mockResolvedValueOnce(redirectResult(301, redirectUrl, true))
      .mockResolvedValueOnce(okFeedResult())

    const items = await fetchRssFeedForTest(feed.id)

    expect(items).toHaveLength(1)
    expect(mockCrawlerRss.mock.calls.map(call => call[0])).toEqual([feed.feedUrl, redirectUrl])
    const updatedFeed = await getRssFeedById(feed.id)
    expect(updatedFeed?.rss_feed_url.url).toBe(feed.feedUrl)
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })
})
