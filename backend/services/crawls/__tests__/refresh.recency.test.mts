import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createEntityRelationWithElection,
  createTestPost,
  createTestUser,
  createTestUserProfileLink,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { deleteTestPostRelatedUrlsByPostIds } from '@voucha/test-helpers/entities/dispatch'
import { setTestHostnameRateLimitedUntil } from '@voucha/test-helpers/entities/url-hostname-network-backoff'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import { fetchRetryConfig } from '@services/crawlers/fetch-retry-config'
import { createCrawl } from '../create.mts'
import { updateCrawl } from '../update.mts'
import {
  readTestCrawlRefreshState,
  setTestCrawlRefreshState,
} from '@voucha/test-helpers/entities/crawl-refresh-state'
import { createCrawler } from '@services/crawlers'
import {
  refreshHostnameCrawler,
  searchCrawlerRefreshUrlCandidatesByHostnameId,
} from '@services/crawlers/refresh'

async function createFixture(urlCount = 4) {
  const hostname = `refresh-recency-${randomUUID()}.example.com`
  const hostnameId = await insertTestUrlHostname({ hostname })
  await updateUrlHostname(hostnameId, { is_crawlable: true })
  const user = await createTestUser()
  const crawler = await createCrawler(user, { hostname_id: hostnameId, crawler_type: 'fetch' })
  const urlIds: string[] = []
  for (let index = 0; index < urlCount; index += 1) {
    urlIds.push(await insertTestUrl({ hostnameId, url: `https://${hostname}/${index}` }))
  }
  return { hostnameId, crawlerId: crawler.id, urlIds, user }
}

describe('crawler refresh recency', () => {
  it('selects never-successful URLs first, then oldest due successes, with stable ID ties', async () => {
    const { hostnameId, urlIds } = await createFixture()
    const [newer, older, neverA, neverB] = urlIds
    await setTestCrawlRefreshState(newer!, {
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: new Date('2026-01-02T00:00:00Z'),
    })
    await setTestCrawlRefreshState(older!, {
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: new Date('2026-01-01T00:00:00Z'),
    })
    const expected = [...[neverA!, neverB!].toSorted(), older!, newer!]
    const selected = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)
    expect(selected.map(row => row.id)).toEqual(expected)
    const excluded = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 2, {}, [
      expected[0]!,
    ])
    expect(excluded.map(row => row.id)).toEqual(expected.slice(1, 3))
    await setTestCrawlRefreshState(newer!, {
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: new Date('2026-01-01T00:00:00Z'),
    })
    const tied = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)
    expect(tied.map(row => row.id)).toEqual([
      ...expected.slice(0, 2),
      ...[older!, newer!].toSorted(),
    ])
  })

  it('immediately excludes failed and in-flight attempts, then admits due failed URLs after healthy ones', async () => {
    const { hostnameId, crawlerId, urlIds } = await createFixture()
    const [failedId, incompleteId, untouchedA, untouchedB] = urlIds
    const failed = await createCrawl(failedId!, crawlerId)
    await updateCrawl(failed.id, failedId!, {
      completed_at: new Date(),
      response_status_code: 503,
      network_error: 'timeout',
    })
    await createCrawl(incompleteId!, crawlerId)
    const selected = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)
    expect(selected.map(row => row.id)).toEqual([untouchedA!, untouchedB!].toSorted())
    const state = await readTestCrawlRefreshState(failedId!)
    expect(state.last_fetch_succeeded_at).toBeNull()
    await setTestCrawlRefreshState(failedId!, {
      ...state,
      last_fetch_failed_at: new Date(Date.now() - 2 * 60 * 60_000),
    })
    // Healthy due URLs come before due failing URLs.
    const due = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)
    expect(due.map(row => row.id)).toEqual([...[untouchedA!, untouchedB!].toSorted(), failedId!])
  })

  it('waits for the hostname age interval after a successful crawl before re-selecting', async () => {
    const { hostnameId, crawlerId, urlIds } = await createFixture()
    const [successfulId, ...untouched] = urlIds
    const crawl = await createCrawl(successfulId!, crawlerId)
    await updateCrawl(crawl.id, successfulId!, {
      completed_at: new Date(),
      response_status_code: 200,
    })
    const recent = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)
    expect(recent.map(row => row.id)).toEqual([...untouched].toSorted())
    // Aging last_fetch_succeeded_at past age_threshold_days (default 1 day) makes it due again.
    await setTestCrawlRefreshState(successfulId!, {
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: new Date(Date.now() - 2 * 86_400_000),
    })
    const due = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)
    expect(due.map(row => row.id)).toEqual([...untouched.toSorted(), successfulId!])
  })

  it('dispatches healthy due URLs even when more older failing URLs exceed the candidate limit', async () => {
    const { hostnameId, urlIds } = await createFixture(7)
    const failingIds = urlIds.slice(0, 5)
    const healthyIds = urlIds.slice(5, 7)
    const oldFailBase = Date.now() - 10 * 86_400_000
    const healthyDueBase = Date.now() - 3 * 86_400_000
    await Promise.all([
      ...failingIds.map((id, i) =>
        setTestCrawlRefreshState(id, {
          last_fetch_failed_at: new Date(oldFailBase + i * 1000),
          last_fetch_succeeded_at: null,
        }),
      ),
      ...healthyIds.map((id, i) =>
        setTestCrawlRefreshState(id, {
          last_fetch_failed_at: null,
          last_fetch_succeeded_at: new Date(healthyDueBase + i * 1000),
        }),
      ),
    ])

    const selected = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 3)
    expect(selected.map(row => row.id)).toEqual([healthyIds[0], healthyIds[1], failingIds[0]])
  })

  it('skips a rate-limited hostname until rate_limit_ends_at passes', async () => {
    const { hostnameId, urlIds } = await createFixture(2)
    await setTestHostnameRateLimitedUntil(hostnameId, new Date(Date.now() + 60_000))
    expect(await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 2)).toEqual([])

    await setTestHostnameRateLimitedUntil(hostnameId, new Date(Date.now() - 1_000))
    expect(
      (await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 2)).map(row => row.id),
    ).toEqual([...urlIds].toSorted())
  })

  it('changes which failing URLs are due when retry_interval_ms changes with no DB write', async () => {
    const { hostnameId, urlIds } = await createFixture(2)
    const [recentFailId, oldFailId] = urlIds
    const now = Date.now()
    await Promise.all([
      setTestCrawlRefreshState(recentFailId!, {
        last_fetch_failed_at: new Date(now - 20 * 60_000),
        last_fetch_succeeded_at: null,
      }),
      setTestCrawlRefreshState(oldFailId!, {
        last_fetch_failed_at: new Date(now - 80 * 60_000),
        last_fetch_succeeded_at: null,
      }),
    ])

    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: 60 * 60_000 }),
    )
    expect(
      (await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)).map(row => row.id),
    ).toEqual([oldFailId])

    onTestFinished(
      overrideDynamicConfigFieldsForTest(fetchRetryConfig, { retry_interval_ms: 10 * 60_000 }),
    )
    expect(
      (await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)).map(row => row.id),
    ).toEqual([oldFailId, recentFailId])
  })

  it('waits 7 days for a Tier 1 URL even when hostname age_threshold_days is 1', async () => {
    const { hostnameId, urlIds, user } = await createFixture(2)
    // url_hostnames.age_threshold_days defaults to 1.
    const [tier1UrlId, plainUrlId] = urlIds
    await createTestUserProfileLink(user.id, tier1UrlId!)
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000)
    await Promise.all([
      setTestCrawlRefreshState(tier1UrlId!, {
        last_fetch_failed_at: null,
        last_fetch_succeeded_at: twoDaysAgo,
      }),
      setTestCrawlRefreshState(plainUrlId!, {
        last_fetch_failed_at: null,
        last_fetch_succeeded_at: twoDaysAgo,
      }),
    ])

    const atTwoDays = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)
    expect(atTwoDays.map(row => row.id)).toEqual([plainUrlId])

    await setTestCrawlRefreshState(tier1UrlId!, {
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: new Date(Date.now() - 8 * 86_400_000),
    })
    const atEightDays = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 4)
    expect(atEightDays.map(row => row.id)).toEqual([tier1UrlId, plainUrlId])
  })

  it('waits 30 days for Tier 2 URLs and uses 7 days when a URL matches both tiers', async () => {
    const { hostnameId, urlIds, user } = await createFixture(3)
    const [bothTiers, freshTier2, dueTier2] = urlIds as [string, string, string]
    const post = await createTestPost({ user })
    onTestFinished(() => deleteTestPostRelatedUrlsByPostIds([post.id]))
    const now = Date.now()
    await Promise.all([
      createTestUserProfileLink(user.id, bothTiers),
      createEntityRelationWithElection(post.id, bothTiers, user.id, 0),
      createEntityRelationWithElection(post.id, freshTier2, user.id, -1),
      createEntityRelationWithElection(post.id, dueTier2, user.id, 0),
      ...[bothTiers, freshTier2].map(id =>
        setTestCrawlRefreshState(id, {
          last_fetch_failed_at: null,
          last_fetch_succeeded_at: new Date(now - 8 * 86_400_000),
        }),
      ),
      setTestCrawlRefreshState(dueTier2, {
        last_fetch_failed_at: null,
        last_fetch_succeeded_at: new Date(now - 31 * 86_400_000),
      }),
    ])

    const candidates = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId)
    expect(candidates.map(row => row.id)).toEqual([dueTier2, bothTiers])
  })

  it('advances past many non-due tier rows ahead of a due URL within a few runs', async () => {
    const { hostnameId, urlIds, user } = await createFixture(22)
    const nonDueTier1Ids = urlIds.slice(0, 20)
    const duePlainUrlId = urlIds[20]!
    const neverCrawledUrlId = urlIds[21]!
    const fiveDaysAgo = new Date(Date.now() - 5 * 86_400_000)
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000)
    await Promise.all([
      ...nonDueTier1Ids.map(urlId => createTestUserProfileLink(user.id, urlId)),
      ...nonDueTier1Ids.map(urlId =>
        setTestCrawlRefreshState(urlId, {
          last_fetch_failed_at: null,
          last_fetch_succeeded_at: fiveDaysAgo,
        }),
      ),
      setTestCrawlRefreshState(duePlainUrlId, {
        last_fetch_failed_at: null,
        last_fetch_succeeded_at: twoDaysAgo,
      }),
    ])

    const first = await refreshHostnameCrawler(hostnameId)
    expect(first.url_ids_to_crawl).toEqual([])
    expect(first.nextCursor).toMatchObject({ selectedUrlIds: [neverCrawledUrlId] })

    const second = await refreshHostnameCrawler(hostnameId, first.nextCursor)
    expect(second.nextCursor).toBeUndefined()
    expect(second.url_ids_to_crawl).toEqual([neverCrawledUrlId, duePlainUrlId])

    const retry = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 3, {}, [
      neverCrawledUrlId,
    ])
    expect(retry.map(row => row.id)).toEqual([duePlainUrlId])
  })
})
