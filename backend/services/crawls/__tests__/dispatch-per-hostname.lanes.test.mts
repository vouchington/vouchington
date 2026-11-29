import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { backgroundCpu as crawlUrls } from '@queues/background-cpu/queues'
import type { CrawlDispatchCursor } from '@queues/crawl-dispatch/types'
import { createCrawler } from '@services/crawlers'
import { fetchRetryConfig } from '@services/crawlers/fetch-retry-config'
import { addUrl } from '@services/urls/upsert'
import { recordHostnameRateLimitUntil } from '@services/urls-hostnames/rate-limit'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import type { PrivateUser } from '@services/users/types'
import { createTestUser, setTestRobotsTxtCache } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { setTestCrawlRefreshState } from '@voucha/test-helpers/entities/crawl-refresh-state'
import {
  acquireTestHostnameSweepBucket,
  getTestHostnameCrawlSweep,
  setTestHostnameCrawlSweep,
} from '@voucha/test-helpers/entities/hostname-crawl-sweeps'
import { setTestHostnameRateLimitedUntil } from '@voucha/test-helpers/entities/url-hostname-network-backoff'
import { createCrawl } from '../create.mts'
import { dispatchCrawlUrlsPerHostname } from '../dispatch-per-hostname.mts'
import { getCrawlHostnameCandidates } from '../hostname-dispatch-candidates.mts'

function readOneHostnameCandidate(bucketDays: number, sweepStartedAt = new Date().toISOString()) {
  return getCrawlHostnameCandidates(
    { sweepStartedAt, rangeLimit: 1, afterBucketDays: bucketDays - 1, bucketDays },
    1,
  )
}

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
    const cursors: Array<{
      sweepStartedAt: string
      lane?: 'healthy' | 'failing'
      afterTimestamp?: string | null
      afterId?: string
    }> = []
    const first = await dispatchCrawlUrlsPerHostname(
      hostnameId,
      { sweepStartedAt },
      async next => {
        cursors.push(next)
      },
      { batchSize: 2, maxRows: 4 },
    )
    expect(first).toEqual({ count: 2, hasMore: true })
    const sortedIds = urls.map(u => u!.id).toSorted()
    const saved = cursors.at(-1)!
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

  it('dispatches a plain URL after a rate limit that started after its hostname sweep', async () => {
    const bucket = await acquireTestHostnameSweepBucket()
    onTestFinished(() => bucket.release())
    const hostname = `rate-limited-sweep-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
    const url = (await addUrl(user.id, `https://${hostname}/plain`))!
    const hostnameId = url.hostname.id
    await updateUrlHostname(hostnameId, { is_crawlable: true })
    const previousSweep = new Date(Date.now() - 60_000).toISOString()
    await setTestHostnameCrawlSweep(hostnameId, bucket.bucketDays, previousSweep)

    const candidate = { id: hostnameId, has_url: true, is_due: false }
    expect(await readOneHostnameCandidate(bucket.bucketDays)).toEqual([candidate])
    await recordHostnameRateLimitUntil(hostnameId, 60_000)
    expect(await readOneHostnameCandidate(bucket.bucketDays)).toEqual([])
    await setTestHostnameRateLimitedUntil(hostnameId, new Date(Date.now() - 1_000))
    expect(await readOneHostnameCandidate(bucket.bucketDays)).toEqual([
      { ...candidate, is_due: true },
    ])

    const resumedSweep = new Date().toISOString()
    expect(
      await dispatchCrawlUrlsPerHostname(hostnameId, { sweepStartedAt: resumedSweep }),
    ).toEqual({ count: 1, hasMore: false })
    expect(
      await crawlUrls.searchJobs({ name: 'crawl.crawl_url', data: { url_id: url.id } }),
    ).toHaveLength(1)
    expect(await getTestHostnameCrawlSweep(hostnameId)).toBe(resumedSweep)
    expect(await readOneHostnameCandidate(bucket.bucketDays)).toEqual([candidate])
  })

  it('retries a failed plain URL at the shared interval after its hostname sweep', async () => {
    const bucket = await acquireTestHostnameSweepBucket()
    onTestFinished(() => bucket.release())
    const hostname = `failed-sweep-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
    const url = (await addUrl(user.id, `https://${hostname}/plain`))!
    const hostnameId = url.hostname.id
    await updateUrlHostname(hostnameId, { is_crawlable: true })
    const previousSweepMs = Date.now() + 1000
    const failedAt = previousSweepMs + 1000
    const retryIntervalMs = 60_000
    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: retryIntervalMs }),
    )
    await setTestHostnameCrawlSweep(
      hostnameId,
      bucket.bucketDays,
      new Date(previousSweepMs).toISOString(),
    )
    await setTestCrawlRefreshState(url.id, {
      last_fetch_failed_at: new Date(failedAt),
      last_fetch_succeeded_at: null,
    })

    const candidate = { id: hostnameId, has_url: true, is_due: false }
    const retryAt = failedAt + retryIntervalMs
    expect(
      await readOneHostnameCandidate(bucket.bucketDays, new Date(retryAt - 1).toISOString()),
    ).toEqual([candidate])
    const sweepStartedAt = new Date(retryAt).toISOString()
    expect(await readOneHostnameCandidate(bucket.bucketDays, sweepStartedAt)).toEqual([
      { ...candidate, is_due: true },
    ])

    expect(await dispatchCrawlUrlsPerHostname(hostnameId, { sweepStartedAt })).toEqual({
      count: 1,
      hasMore: false,
    })
    expect(
      await crawlUrls.searchJobs({ name: 'crawl.crawl_url', data: { url_id: url.id } }),
    ).toHaveLength(1)
    expect(await getTestHostnameCrawlSweep(hostnameId)).toBe(sweepStartedAt)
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
    const cursors: CrawlDispatchCursor[] = []
    const result = await dispatchCrawlUrlsPerHostname(
      hostnameId,
      { sweepStartedAt },
      async next => {
        cursors.push(next)
        if (cursors.length === 2) {
          await setTestHostnameRateLimitedUntil(hostnameId, new Date(Date.now() + 60_000))
        }
      },
      { batchSize: 1, maxRows: 4 },
    )

    expect(result).toEqual({ count: 1, hasMore: false })
    expect(cursors).toEqual([
      { sweepStartedAt },
      { sweepStartedAt, lane: 'healthy', afterId: sortedIds[0], afterTimestamp: null },
    ])
    expect(await getTestHostnameCrawlSweep(hostnameId)).toBeNull()

    await setTestHostnameRateLimitedUntil(hostnameId, new Date(Date.now() - 1_000))
    const resumed = await dispatchCrawlUrlsPerHostname(hostnameId, cursors.at(-1), undefined, {
      batchSize: 4,
      maxRows: 4,
    })
    expect(resumed).toEqual({ count: 2, hasMore: false })
    expect(await getTestHostnameCrawlSweep(hostnameId)).not.toBeNull()
  })
})
