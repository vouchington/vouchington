import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { TierCrawlDispatchCursor } from '@queues/crawl-dispatch/types'
import { backgroundCpu as crawlUrls } from '@queues/background-cpu/queues'
import { fetchRetryConfig } from '@services/crawlers/fetch-retry-config'
import { createEntityRelationWithElection, createTestPost } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { deleteTestPostRelatedUrlsByPostIds } from '@voucha/test-helpers/entities/dispatch'
import { setTestCrawlRefreshState } from '@voucha/test-helpers/entities/crawl-refresh-state'
import { setTestHostnameRateLimitedUntil } from '@voucha/test-helpers/entities/url-hostname-network-backoff'
import { useDispatchTierLanesHarness } from '@voucha/test-helpers/services/crawls/dispatch-tier-lanes-harness'
import { dispatchTier2CrawlUrls } from '../dispatch-tier-urls.mts'

async function countJobs(urlId: string) {
  const jobs = await crawlUrls.searchJobs({ name: 'crawl.crawl_url', data: { url_id: urlId } })
  return jobs.length
}

describe('dispatch-tier2-urls two-lane scheduling', () => {
  const { getUser, ownedUrlWindow, createTestUrl } = useDispatchTierLanesHarness()

  it('dispatches Tier 2 healthy (votes_score_net <= 0) with 30d freshness and excludes Tier 1', async () => {
    const user = getUser()
    const window = ownedUrlWindow(4)
    const hostname = `tier2-healthy-${randomUUID()}.localhost`
    const [dueZeroVote, freshNegVote, positiveTier1, dueFailing] = await Promise.all(
      window.ids.map((id, i) => createTestUrl(hostname, `/t2/${i}`, id)),
    )
    const [p1, p2, p3, p4] = await Promise.all(
      Array.from({ length: 4 }, () => createTestPost({ user })),
    )
    await Promise.all([
      createEntityRelationWithElection(p1.id, dueZeroVote!.id, user.id, 0),
      createEntityRelationWithElection(p2.id, freshNegVote!.id, user.id, -1),
      createEntityRelationWithElection(p3.id, positiveTier1!.id, user.id, 1),
      createEntityRelationWithElection(p4.id, dueFailing!.id, user.id, 0),
    ])

    const sweepMs = new Date(window.cursor.sweepStartedAt).getTime()
    await Promise.all([
      setTestCrawlRefreshState(dueZeroVote!.id, {
        last_fetch_failed_at: null,
        last_fetch_succeeded_at: new Date(sweepMs - 31 * 86_400_000),
      }),
      setTestCrawlRefreshState(freshNegVote!.id, {
        last_fetch_failed_at: null,
        last_fetch_succeeded_at: new Date(sweepMs - 10 * 86_400_000),
      }),
      setTestCrawlRefreshState(dueFailing!.id, {
        last_fetch_failed_at: new Date(sweepMs - 2 * 60 * 60_000),
        last_fetch_succeeded_at: null,
      }),
    ])

    const healthyRes = await dispatchTier2CrawlUrls(
      { ...window.cursor, lane: 'healthy' },
      undefined,
      { batchSize: 4, maxRows: 4 },
    )
    expect(healthyRes.count).toBe(1)
    expect(await countJobs(dueZeroVote!.id)).toBe(1)
    expect(await countJobs(freshNegVote!.id)).toBe(0)
    expect(await countJobs(positiveTier1!.id)).toBe(0)
    expect(await countJobs(dueFailing!.id)).toBe(0)
  })

  it('dispatches Tier 2 failing lane URLs based on retry_interval_ms with no DB write', async () => {
    const user = getUser()
    const window = ownedUrlWindow(2)
    const hostname = `tier2-failing-${randomUUID()}.localhost`
    const [recentFail, oldFail] = await Promise.all(
      window.ids.map((id, i) => createTestUrl(hostname, `/t2f/${i}`, id)),
    )
    const [p1, p2] = await Promise.all([createTestPost({ user }), createTestPost({ user })])
    await Promise.all([
      createEntityRelationWithElection(p1.id, recentFail!.id, user.id, 0),
      createEntityRelationWithElection(p2.id, oldFail!.id, user.id, -1),
    ])

    const sweepMs = new Date(window.cursor.sweepStartedAt).getTime()
    await Promise.all([
      setTestCrawlRefreshState(recentFail!.id, {
        last_fetch_failed_at: new Date(sweepMs - 20 * 60_000),
        last_fetch_succeeded_at: null,
      }),
      setTestCrawlRefreshState(oldFail!.id, {
        last_fetch_failed_at: new Date(sweepMs - 80 * 60_000),
        last_fetch_succeeded_at: null,
      }),
    ])

    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: 60 * 60_000 }),
    )
    await dispatchTier2CrawlUrls({ ...window.cursor, lane: 'failing' }, undefined, {
      batchSize: 2,
      maxRows: 2,
    })
    expect(await countJobs(oldFail!.id)).toBe(1)
    expect(await countJobs(recentFail!.id)).toBe(0)

    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: 10 * 60_000 }),
    )
    await dispatchTier2CrawlUrls({ ...window.cursor, lane: 'failing' }, undefined, {
      batchSize: 2,
      maxRows: 2,
    })
    expect(await countJobs(recentFail!.id)).toBe(1)
  })

  it('peeks failing lane at cap boundary when healthy finishes on the last raw row', async () => {
    const user = getUser()
    const window = ownedUrlWindow(2)
    const hostname = `tier2-cap-peek-${randomUUID()}.localhost`
    const [dueHealthy, dueFailing] = await Promise.all(
      window.ids.map((id, i) => createTestUrl(hostname, `/t2p/${i}`, id)),
    )
    const [p1, p2] = await Promise.all([createTestPost({ user }), createTestPost({ user })])
    await Promise.all([
      createEntityRelationWithElection(p1.id, dueHealthy!.id, user.id, 0),
      createEntityRelationWithElection(p2.id, dueFailing!.id, user.id, 0),
    ])

    const sweepMs = new Date(window.cursor.sweepStartedAt).getTime()
    await Promise.all([
      setTestCrawlRefreshState(dueHealthy!.id, {
        last_fetch_failed_at: null,
        last_fetch_succeeded_at: new Date(sweepMs - 40 * 86_400_000),
      }),
      setTestCrawlRefreshState(dueFailing!.id, {
        last_fetch_failed_at: new Date(sweepMs - 2 * 60 * 60_000),
        last_fetch_succeeded_at: null,
      }),
    ])

    const saveCursor = vi
      .fn<(cursor: TierCrawlDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
    const first = await dispatchTier2CrawlUrls({ ...window.cursor, lane: 'healthy' }, saveCursor, {
      batchSize: 2,
      maxRows: 2,
    })
    expect(first).toEqual({ count: 1, hasMore: true })
    expect(saveCursor.mock.lastCall?.[0]).toMatchObject({
      sweepStartedAt: window.cursor.sweepStartedAt,
      lane: 'failing',
    })
    const savedAfterId = saveCursor.mock.lastCall?.[0]?.afterId
    expect(savedAfterId === undefined || savedAfterId < dueFailing!.id).toBe(true)
    expect(await countJobs(dueHealthy!.id)).toBe(1)
    expect(await countJobs(dueFailing!.id)).toBe(0)

    const second = await dispatchTier2CrawlUrls({ ...window.cursor, lane: 'failing' }, undefined, {
      batchSize: 2,
      maxRows: 2,
    })
    expect(second).toEqual({ count: 1, hasMore: false })
    expect(await countJobs(dueFailing!.id)).toBe(1)
  })

  it('returns hasMore false when the cap-boundary failing peek finds no due failing Tier 2 rows', async () => {
    const user = getUser()
    const window = ownedUrlWindow(2, { earliestEpoch: true })
    const hostname = `tier2-peek-empty-${randomUUID()}.localhost`
    const urls = await Promise.all(
      window.ids.map((id, i) => createTestUrl(hostname, `/t2pe/${i}`, id)),
    )
    const posts = await Promise.all(urls.map(() => createTestPost({ user })))
    await Promise.all(
      urls.map((u, i) => createEntityRelationWithElection(posts[i]!.id, u.id, user.id, 0)),
    )
    onTestFinished(() => deleteTestPostRelatedUrlsByPostIds(posts.map(p => p.id)))
    const sweepMs = new Date(window.cursor.sweepStartedAt).getTime()
    await Promise.all(
      urls.map(u =>
        setTestCrawlRefreshState(u.id, {
          last_fetch_failed_at: null,
          last_fetch_succeeded_at: new Date(sweepMs - 40 * 86_400_000),
        }),
      ),
    )

    const saveCursor = vi
      .fn<(cursor: TierCrawlDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
    const result = await dispatchTier2CrawlUrls({ ...window.cursor, lane: 'healthy' }, saveCursor, {
      batchSize: 2,
      maxRows: 2,
    })
    expect(result).toEqual({ count: 2, hasMore: false })
    expect(saveCursor.mock.lastCall?.[0]?.lane).toBe('healthy')
  })

  it('advances past a rate-limited host holding more due Tier 2 rows than the read cap within a few runs', async () => {
    const user = getUser()
    const window = ownedUrlWindow(5)
    const rateLimitedHost = `tier2-rl-front-${randomUUID()}.localhost`
    const healthyHost = `tier2-healthy-behind-${randomUUID()}.localhost`
    const blockedUrls = await Promise.all(
      window.ids.slice(0, 3).map((id, i) => createTestUrl(rateLimitedHost, `/rl/${i}`, id)),
    )
    const healthyUrls = await Promise.all(
      window.ids.slice(3).map((id, i) => createTestUrl(healthyHost, `/ok/${i}`, id)),
    )
    const allUrls = [...blockedUrls, ...healthyUrls]
    const posts = await Promise.all(allUrls.map(() => createTestPost({ user })))
    await Promise.all(
      allUrls.map((u, i) => createEntityRelationWithElection(posts[i]!.id, u.id, user.id, 0)),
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
      const res = await dispatchTier2CrawlUrls(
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
