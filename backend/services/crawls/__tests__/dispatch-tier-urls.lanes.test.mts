import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { TierCrawlDispatchCursor } from '@queues/crawl-dispatch/types'
import { backgroundCpu as crawlUrls } from '@queues/background-cpu/queues'
import { createCrawler } from '@services/crawlers'
import { fetchRetryConfig } from '@services/crawlers/fetch-retry-config'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import {
  createTestUserProfileLink,
  insertTestUrlDirect,
  setTestRobotsTxtCache,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { deleteTestUserProfileLinksByUrlIds } from '@voucha/test-helpers/entities/dispatch'
import { setTestCrawlRefreshState } from '@voucha/test-helpers/entities/crawl-refresh-state'
import { setTestHostnameRateLimitedUntil } from '@voucha/test-helpers/entities/url-hostname-network-backoff'
import { useDispatchTierLanesHarness } from '@voucha/test-helpers/services/crawls/dispatch-tier-lanes-harness'
import { createCrawl } from '../create.mts'
import { dispatchTier1CrawlUrls } from '../dispatch-tier-urls.mts'

async function countJobs(urlId: string) {
  const jobs = await crawlUrls.searchJobs({ name: 'crawl.crawl_url', data: { url_id: urlId } })
  return jobs.length
}

describe('dispatch-tier-urls two-lane scheduling', () => {
  const { getUser, trackHostname, ownedUrlWindow, createTestUrl } = useDispatchTierLanesHarness()

  it('skips rate-limited hostnames until rate_limit_ends_at passes', async () => {
    const user = getUser()
    const window = ownedUrlWindow(1)
    const hostname = `tier-ratelimit-${randomUUID()}.localhost`
    const url = await createTestUrl(hostname, '/profile', window.ids[0]!)
    await createTestUserProfileLink(user.id, url.id)
    await setTestHostnameRateLimitedUntil(url.hostname.id, new Date(Date.now() + 60_000))

    await dispatchTier1CrawlUrls({ ...window.cursor, lane: 'healthy' }, undefined, {
      batchSize: 1,
      maxRows: 1,
    })
    expect(await countJobs(url.id)).toBe(0)

    await setTestHostnameRateLimitedUntil(url.hostname.id, new Date(Date.now() - 1_000))
    await dispatchTier1CrawlUrls({ ...window.cursor, lane: 'healthy' }, undefined, {
      batchSize: 1,
      maxRows: 1,
    })
    expect(await countJobs(url.id)).toBe(1)
  })

  it('dispatches healthy due Tier 1 URLs even when older failing URLs exceed one run cap', async () => {
    const user = getUser()
    const window = ownedUrlWindow(7)
    const hostname = `tier-stuck-${randomUUID()}.localhost`
    const urls = await Promise.all(
      window.ids.map((id, i) => createTestUrl(hostname, `/u/${i}`, id)),
    )
    await Promise.all(urls.map(u => createTestUserProfileLink(user.id, u.id)))

    const sweepMs = new Date(window.cursor.sweepStartedAt).getTime()
    const failingUrls = urls.slice(0, 5)
    const healthyUrls = urls.slice(5, 7)
    await Promise.all([
      ...failingUrls.map((u, i) =>
        setTestCrawlRefreshState(u.id, {
          last_fetch_failed_at: new Date(sweepMs - 20 * 86_400_000 + i * 1000),
          last_fetch_succeeded_at: null,
        }),
      ),
      ...healthyUrls.map((u, i) =>
        setTestCrawlRefreshState(u.id, {
          last_fetch_failed_at: null,
          last_fetch_succeeded_at: new Date(sweepMs - 10 * 86_400_000 + i * 1000),
        }),
      ),
    ])

    const result = await dispatchTier1CrawlUrls(window.cursor, undefined, {
      batchSize: 7,
      maxRows: 7,
    })
    expect(result.count).toBe(2)
    for (const healthy of healthyUrls) expect(await countJobs(healthy.id)).toBe(1)
    for (const failing of failingUrls) expect(await countJobs(failing.id)).toBe(0)
  })

  it('changes which failing Tier 1 URLs are due when retry_interval_ms changes with no DB write', async () => {
    const user = getUser()
    const window = ownedUrlWindow(2)
    const hostname = `tier-retry-config-${randomUUID()}.localhost`
    const [recentFail, oldFail] = await Promise.all([
      createTestUrl(hostname, '/recent-fail', window.ids[0]!),
      createTestUrl(hostname, '/old-fail', window.ids[1]!),
    ])
    await Promise.all([
      createTestUserProfileLink(user.id, recentFail.id),
      createTestUserProfileLink(user.id, oldFail.id),
    ])
    const sweepMs = new Date(window.cursor.sweepStartedAt).getTime()
    await Promise.all([
      setTestCrawlRefreshState(recentFail.id, {
        last_fetch_failed_at: new Date(sweepMs - 20 * 60_000),
        last_fetch_succeeded_at: null,
      }),
      setTestCrawlRefreshState(oldFail.id, {
        last_fetch_failed_at: new Date(sweepMs - 80 * 60_000),
        last_fetch_succeeded_at: null,
      }),
    ])

    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: 60 * 60_000 }),
    )
    await dispatchTier1CrawlUrls({ ...window.cursor, lane: 'failing' })
    expect(await countJobs(oldFail.id)).toBe(1)
    expect(await countJobs(recentFail.id)).toBe(0)

    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: 10 * 60_000 }),
    )
    await dispatchTier1CrawlUrls({ ...window.cursor, lane: 'failing' })
    expect(await countJobs(recentFail.id)).toBe(1)
  })

  it('does not select a URL currently being crawled', async () => {
    const user = getUser()
    const hostname = `tier-inflight-${randomUUID()}.localhost`
    await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
    trackHostname(hostname)
    const url = await insertTestUrlDirect(user.id, `https://${hostname}/inflight`)
    expect(url).toBeTruthy()
    await updateUrlHostname(url!.hostname.id, { is_crawlable: true })
    onTestFinished(async () => {
      await updateUrlHostname(url!.hostname.id, { is_crawlable: false })
    })
    await createTestUserProfileLink(user.id, url!.id)
    const crawler = await createCrawler(user, {
      hostname_id: url!.hostname.id,
      crawler_type: 'fetch',
    })
    const crawl = await createCrawl(url!.id, crawler.id)
    const sweepStartedAt = new Date(crawl.created_at.getTime() + 1_000).toISOString()
    const beforeUrlId = BigInt(`0x${url!.id.replaceAll('-', '')}`) - 1n
    const hex = beforeUrlId.toString(16).padStart(32, '0')
    const afterId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`

    await dispatchTier1CrawlUrls({ sweepStartedAt, lane: 'healthy', afterId }, undefined, {
      batchSize: 1,
      maxRows: 1,
    })
    await dispatchTier1CrawlUrls({ sweepStartedAt, lane: 'failing', afterId }, undefined, {
      batchSize: 1,
      maxRows: 1,
    })
    expect(await countJobs(url!.id)).toBe(0)
  })

  it('does not skip rows read past batchLimit when advancing the cursor', async () => {
    const user = getUser()
    const window = ownedUrlWindow(4)
    const hostname = `tier-unconsumed-${randomUUID()}.localhost`
    const urls = await Promise.all(
      window.ids.map((id, i) => createTestUrl(hostname, `/u/${i}`, id)),
    )
    await Promise.all(urls.map(u => createTestUserProfileLink(user.id, u.id)))

    // batchSize=2, maxRows=4 reads all 4 visible rows in one query (rawLimit=4), consumes only 2,
    // and sets the cursor to urls[1] (last consumed), not urls[3] (last read).
    const saveCursor = vi
      .fn<(cursor: TierCrawlDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
    const first = await dispatchTier1CrawlUrls({ ...window.cursor, lane: 'healthy' }, saveCursor, {
      batchSize: 2,
      maxRows: 4,
    })
    expect(first).toEqual({ count: 2, hasMore: true })
    expect(saveCursor.mock.lastCall?.[0]?.afterId).toBe(urls[1]!.id)
    expect(await countJobs(urls[0]!.id)).toBe(1)
    expect(await countJobs(urls[1]!.id)).toBe(1)
    expect(await countJobs(urls[2]!.id)).toBe(0)
    expect(await countJobs(urls[3]!.id)).toBe(0)

    // Resuming from the saved cursor dispatches the remaining two unconsumed rows.
    const second = await dispatchTier1CrawlUrls(
      {
        sweepStartedAt: window.cursor.sweepStartedAt,
        lane: 'healthy',
        afterId: saveCursor.mock.lastCall![0].afterId,
      },
      undefined,
      { batchSize: 2, maxRows: 2 },
    )
    expect(second.count).toBe(2)
    expect(await countJobs(urls[2]!.id)).toBe(1)
    expect(await countJobs(urls[3]!.id)).toBe(1)
  })

  it('returns hasMore false when the cap-boundary failing peek finds no due failing Tier 1 rows', async () => {
    const user = getUser()
    const window = ownedUrlWindow(2, { earliestEpoch: true })
    const hostname = `tier1-peek-empty-${randomUUID()}.localhost`
    const urls = await Promise.all(
      window.ids.map((id, i) => createTestUrl(hostname, `/pe/${i}`, id)),
    )
    await Promise.all(urls.map(u => createTestUserProfileLink(user.id, u.id)))
    onTestFinished(() => deleteTestUserProfileLinksByUrlIds(urls.map(u => u.id)))
    const sweepMs = new Date(window.cursor.sweepStartedAt).getTime()
    await Promise.all(
      urls.map(u =>
        setTestCrawlRefreshState(u.id, {
          last_fetch_failed_at: null,
          last_fetch_succeeded_at: new Date(sweepMs - 10 * 86_400_000),
        }),
      ),
    )

    const saveCursor = vi
      .fn<(cursor: TierCrawlDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
    const result = await dispatchTier1CrawlUrls({ ...window.cursor, lane: 'healthy' }, saveCursor, {
      batchSize: 2,
      maxRows: 2,
    })
    expect(result).toEqual({ count: 2, hasMore: false })
    expect(saveCursor.mock.lastCall?.[0]?.lane).toBe('healthy')
  })

  it('advances past a rate-limited host holding more due rows than the read cap within a few runs', async () => {
    const user = getUser()
    const window = ownedUrlWindow(5)
    const rateLimitedHost = `tier1-rl-front-${randomUUID()}.localhost`
    const healthyHost = `tier1-healthy-behind-${randomUUID()}.localhost`
    const blockedUrls = await Promise.all(
      window.ids.slice(0, 3).map((id, i) => createTestUrl(rateLimitedHost, `/rl/${i}`, id)),
    )
    const healthyUrls = await Promise.all(
      window.ids.slice(3).map((id, i) => createTestUrl(healthyHost, `/ok/${i}`, id)),
    )
    await Promise.all(
      [...blockedUrls, ...healthyUrls].map(u => createTestUserProfileLink(user.id, u.id)),
    )
    await setTestHostnameRateLimitedUntil(
      blockedUrls[0]!.hostname.id,
      new Date(Date.now() + 60_000),
    )

    let cursor: { sweepStartedAt: string; lane?: 'healthy' | 'failing'; afterId?: string } = {
      ...window.cursor,
      lane: 'healthy',
    }
    let totalDispatched = 0
    for (let run = 0; run < 4 && totalDispatched < healthyUrls.length; run += 1) {
      let saved = cursor
      const res = await dispatchTier1CrawlUrls(
        cursor,
        async next => {
          saved = next
        },
        { batchSize: 2, maxRows: 2 },
      )
      totalDispatched += res.count
      cursor = saved
      if (!res.hasMore) break
    }

    expect(totalDispatched).toBe(healthyUrls.length)
    for (const u of blockedUrls) expect(await countJobs(u.id)).toBe(0)
    for (const u of healthyUrls) expect(await countJobs(u.id)).toBe(1)
  })
})
