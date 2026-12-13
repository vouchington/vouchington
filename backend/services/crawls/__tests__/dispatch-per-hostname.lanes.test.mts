import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { backgroundCpu as crawlUrls } from '@queues/background-cpu/queues'
import type { CrawlDispatchCursor, CrawlHostnameDispatchCursor } from '@queues/crawl-dispatch/types'
import { createCrawler } from '@services/crawlers'
import { fetchRetryConfig } from '@services/crawlers/fetch-retry-config'
import { addUrl } from '@services/urls/upsert'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import type { PrivateUser } from '@services/users/types'
import {
  createTestUser,
  insertTestRssFeedDirect,
  setTestRobotsTxtCache,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { setTestCrawlRefreshState } from '@voucha/test-helpers/entities/crawl-refresh-state'
import {
  acquireTestHostnameSweepBucket,
  getTestHostnameCrawlSweep,
  setTestHostnameCrawlSweep,
} from '@voucha/test-helpers/entities/hostname-crawl-sweeps'
import { setTestHostnameRateLimitedUntil } from '@voucha/test-helpers/entities/url-hostname-network-backoff'
import { createCrawl } from '../create.mts'
import { dispatchCrawlHostnames } from '../dispatch-crawl-hostnames.mts'
import { dispatchCrawlUrlsPerHostname } from '../dispatch-per-hostname.mts'
import { crawlDispatchConfig } from '../work-limits.mts'

describe('dispatch-per-hostname two-lane scheduling', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('dispatches healthy due URLs even when older failing URLs exceed the per-run cap', async () => {
    const hostnameValue = `dispatch-stuck-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostnameValue, 'User-agent: *\nAllow: /')
    const urls = await Promise.all(
      Array.from({ length: 7 }, (_, i) => addUrl(user.id, `https://${hostnameValue}/p/${i}`)),
    )
    const hostnameId = urls[0]!.hostname.id
    await updateUrlHostname(hostnameId, { is_crawlable: true })
    const sweepStartedAt = new Date(Date.now() + 60_000).toISOString()
    const sweepMs = new Date(sweepStartedAt).getTime()
    const failingUrls = urls.slice(0, 5)
    const healthyUrls = urls.slice(5, 7)

    await Promise.all([
      ...failingUrls.map((u, i) =>
        setTestCrawlRefreshState(u!.id, {
          last_fetch_failed_at: new Date(sweepMs - 10 * 86_400_000 + i * 1000),
          last_fetch_succeeded_at: null,
        }),
      ),
      ...healthyUrls.map((u, i) =>
        setTestCrawlRefreshState(u!.id, {
          last_fetch_failed_at: null,
          last_fetch_succeeded_at: new Date(sweepMs - 3 * 86_400_000 + i * 1000),
        }),
      ),
    ])

    const result = await dispatchCrawlUrlsPerHostname(hostnameId, { sweepStartedAt }, undefined, {
      batchSize: 2,
      maxRows: 3,
    })
    expect(result).toEqual({ count: 3, hasMore: true })
    for (const healthy of healthyUrls) {
      const jobs = await crawlUrls.searchJobs({
        name: 'crawl.crawl_url',
        data: { url_id: healthy!.id },
      })
      expect(jobs).toHaveLength(1)
    }
  })

  it('skips a rate-limited hostname until rate_limit_ends_at passes', async () => {
    const hostnameValue = `dispatch-ratelimit-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostnameValue, 'User-agent: *\nAllow: /')
    const url = await addUrl(user.id, `https://${hostnameValue}/test`)
    await updateUrlHostname(url!.hostname.id, { is_crawlable: true })
    const sweepStartedAt = new Date(Date.now() + 60_000).toISOString()

    await setTestHostnameRateLimitedUntil(url!.hostname.id, new Date(Date.now() + 60_000))
    expect(await dispatchCrawlUrlsPerHostname(url!.hostname.id, { sweepStartedAt })).toEqual({
      count: 0,
      hasMore: false,
    })

    await setTestHostnameRateLimitedUntil(url!.hostname.id, new Date(Date.now() - 1_000))
    expect(await dispatchCrawlUrlsPerHostname(url!.hostname.id, { sweepStartedAt })).toEqual({
      count: 1,
      hasMore: false,
    })
  })

  it('changes which failing URLs are due when retry_interval_ms changes with no DB write', async () => {
    const hostnameValue = `dispatch-retry-config-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostnameValue, 'User-agent: *\nAllow: /')
    const url = await addUrl(user.id, `https://${hostnameValue}/test`)
    await updateUrlHostname(url!.hostname.id, { is_crawlable: true })
    const sweepStartedAt = new Date(Date.now() + 60_000).toISOString()
    await setTestCrawlRefreshState(url!.id, {
      last_fetch_failed_at: new Date(new Date(sweepStartedAt).getTime() - 20 * 60_000),
      last_fetch_succeeded_at: null,
    })

    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: 60 * 60_000 }),
    )
    expect(await dispatchCrawlUrlsPerHostname(url!.hostname.id, { sweepStartedAt })).toEqual({
      count: 0,
      hasMore: false,
    })

    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: 10 * 60_000 }),
    )
    expect(await dispatchCrawlUrlsPerHostname(url!.hostname.id, { sweepStartedAt })).toEqual({
      count: 1,
      hasMore: false,
    })
  })

  it('does not select a URL currently being crawled', async () => {
    const hostnameValue = `dispatch-being-crawled-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostnameValue, 'User-agent: *\nAllow: /')
    const url = await addUrl(user.id, `https://${hostnameValue}/test`)
    await updateUrlHostname(url!.hostname.id, { is_crawlable: true })
    const crawler = await createCrawler(user, {
      hostname_id: url!.hostname.id,
      crawler_type: 'fetch',
    })
    await createCrawl(url!.id, crawler.id)

    expect(await dispatchCrawlUrlsPerHostname(url!.hostname.id)).toEqual({
      count: 0,
      hasMore: false,
    })
  })

  it('does not skip rows read past batchLimit when advancing the cursor', async () => {
    const hostnameValue = `dispatch-unconsumed-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostnameValue, 'User-agent: *\nAllow: /')
    const urls = await Promise.all(
      Array.from({ length: 4 }, (_, i) => addUrl(user.id, `https://${hostnameValue}/p/${i}`)),
    )
    const hostnameId = urls[0]!.hostname.id
    await updateUrlHostname(hostnameId, { is_crawlable: true })
    const sweepStartedAt = new Date(Date.now() + 60_000).toISOString()

    // batchSize=2, maxRows=4 reads all 4 visible rows in one query (rawLimit=4), consumes only 2,
    // and advances the cursor to urls[1] (last consumed), not urls[3] (last read).
    const saveCursor = vi
      .fn<(cursor: CrawlDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
    const first = await dispatchCrawlUrlsPerHostname(hostnameId, { sweepStartedAt }, saveCursor, {
      batchSize: 2,
      maxRows: 4,
    })
    expect(first).toEqual({ count: 2, hasMore: true })
    const sortedIds = urls.map(u => u!.id).toSorted()
    const saved = saveCursor.mock.lastCall![0]
    expect(saved.afterId).toBe(sortedIds[1])

    const second = await dispatchCrawlUrlsPerHostname(hostnameId, saved, undefined, {
      batchSize: 2,
      maxRows: 4,
    })
    expect(second).toEqual({ count: 2, hasMore: false })
    for (const u of urls) {
      const jobs = await crawlUrls.searchJobs({ name: 'crawl.crawl_url', data: { url_id: u!.id } })
      expect(jobs).toHaveLength(1)
    }
  })

  it('stops without advancing the cursor or crawl_swept_at when rate-limited mid-run', async () => {
    const hostnameValue = `dispatch-midrun-rl-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostnameValue, 'User-agent: *\nAllow: /')
    const urls = await Promise.all(
      Array.from({ length: 3 }, (_, i) => addUrl(user.id, `https://${hostnameValue}/p/${i}`)),
    )
    const hostnameId = urls[0]!.hostname.id
    await updateUrlHostname(hostnameId, { is_crawlable: true })
    const sweepStartedAt = new Date(Date.now() + 60_000).toISOString()
    const sortedIds = urls.map(u => u!.id).toSorted()
    const saveCursor = vi
      .fn<(cursor: CrawlDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(async () => {
        await setTestHostnameRateLimitedUntil(hostnameId, new Date(Date.now() + 60_000))
      })
    const result = await dispatchCrawlUrlsPerHostname(hostnameId, { sweepStartedAt }, saveCursor, {
      batchSize: 1,
      maxRows: 4,
    })

    expect(result).toEqual({ count: 1, hasMore: false })
    expect(saveCursor.mock.calls.map(([cursor]) => cursor)).toEqual([
      { sweepStartedAt },
      { sweepStartedAt, lane: 'healthy', afterId: sortedIds[0], afterTimestamp: null },
    ])
    expect(await getTestHostnameCrawlSweep(hostnameId)).toBeNull()

    await setTestHostnameRateLimitedUntil(hostnameId, new Date(Date.now() - 1_000))
    const resumed = await dispatchCrawlUrlsPerHostname(
      hostnameId,
      saveCursor.mock.lastCall?.[0],
      undefined,
      {
        batchSize: 4,
        maxRows: 4,
      },
    )
    expect(resumed).toEqual({ count: 2, hasMore: false })
    expect(await getTestHostnameCrawlSweep(hostnameId)).not.toBeNull()
  })

  it.each([
    { outcome: 'finds the eligible URL', tailIsFeed: false, movesBucket: false, count: 1 },
    { outcome: 'skips a moved host', tailIsFeed: false, movesBucket: true, count: 0 },
    { outcome: 'exhausts a short page', tailIsFeed: true, movesBucket: false, count: 0 },
  ])('saves a failing probe and $outcome on resume', async ({ tailIsFeed, movesBucket, count }) => {
    const bucket = await acquireTestHostnameSweepBucket()
    onTestFinished(() => bucket.release())
    const hostname = `failing-probe-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
    const page = (await addUrl(user.id, `https://${hostname}/page`))!
    const hostnameId = page.hostname.id
    const addFeed = async (i: number) =>
      (await insertTestRssFeedDirect({ rssFeedUrl: `https://${hostname}/feed-${i}.xml` }))
        .rss_feed_url_id
    const first = await addFeed(1)
    const second = await addFeed(2)
    const tail = tailIsFeed ? await addFeed(3) : page.id
    const sweepStartedAt = new Date(Date.now() + 60_000).toISOString()
    await updateUrlHostname(hostnameId, { is_crawlable: true })
    await setTestHostnameCrawlSweep(hostnameId, bucket.bucketDays, sweepStartedAt)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(crawlDispatchConfig, { hostname_failing_probe_size: 2 }),
    )
    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: 60_000 }),
    )
    const failedAtMs = Date.parse(sweepStartedAt) - 120_000
    await Promise.all(
      [first, second, tail].map((id, i) =>
        setTestCrawlRefreshState(id, {
          last_fetch_failed_at: new Date(failedAtMs + i * 1000),
          last_fetch_succeeded_at: null,
        }),
      ),
    )
    const cursor = {
      sweepStartedAt,
      rangeLimit: 1,
      afterBucketDays: bucket.bucketDays - 1,
      bucketDays: bucket.bucketDays,
    }
    const save = vi
      .fn<(cursor: CrawlHostnameDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
    const jobs = () =>
      crawlUrls.searchJobs({
        name: 'crawl.crawl_urls_per_hostname_dispatcher',
        data: { hostname_id: hostnameId },
      })

    expect(await dispatchCrawlHostnames(cursor, save, 1)).toEqual({ count: 0, hasMore: true })
    const pending = save.mock.lastCall![0]
    expect(pending).toEqual({
      ...cursor,
      failingProbe: {
        hostnameId,
        afterTimestamp: new Date(failedAtMs + 1000).toISOString().replace('Z', '000Z'),
        afterId: second,
      },
    })
    expect(await jobs()).toHaveLength(0)

    if (movesBucket) await setTestHostnameCrawlSweep(hostnameId, 1, sweepStartedAt)
    save.mockClear()
    const resumed = await dispatchCrawlHostnames(pending, save, 1)
    expect(resumed.count).toBe(count)
    expect(
      save.mock.calls.findLast(([next]) => next.bucketDays === bucket.bucketDays)?.[0],
    ).toEqual({
      ...cursor,
      afterId: hostnameId,
    })
    expect(await jobs()).toHaveLength(count)
  })
})
