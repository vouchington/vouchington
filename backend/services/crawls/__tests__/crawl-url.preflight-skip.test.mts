import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createCrawler } from '@services/crawlers'
import { addUrl } from '@services/urls/upsert'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import type { PrivateUser } from '@services/users/types'
import { createTestUser, insertTestUrlDirect, setTestRobotsTxtCache } from '@voucha/test-helpers'
import { readTestCrawlRefreshState } from '@voucha/test-helpers/entities/crawl-refresh-state'
import { openTestHostnameNetworkBackoff } from '@voucha/test-helpers/entities/url-hostname-network-backoff'
import { crawlUrl } from '../crawl-url.mts'
import { dispatchCrawlUrlsPerHostname } from '../dispatch-per-hostname.mts'

describe('crawlUrl preflight skips stamp last_fetch_failed_at', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('stamps last_fetch_failed_at on robots disallow, no crawler, and open network backoff', async () => {
    const robotsHost = `preflight-skip-robots-${randomUUID()}.example.com`
    await setTestRobotsTxtCache(robotsHost, 'User-agent: *\nDisallow: /')
    const robotsUrl = (await addUrl(user.id, `https://${robotsHost}/blocked`))!
    await updateUrlHostname(robotsUrl.hostname.id, { is_crawlable: true })
    await createCrawler(user, { hostname_id: robotsUrl.hostname.id, crawler_type: 'fetch' })

    const noCrawlerHost = `preflight-skip-nocrawler-${randomUUID()}.example.com`
    // insertTestUrlDirect skips url_hostname:created so the background listener never creates a default crawler.
    const noCrawlerUrl = (await insertTestUrlDirect(user.id, `https://${noCrawlerHost}/page`))!
    await updateUrlHostname(noCrawlerUrl.hostname.id, { is_crawlable: true })

    const backoffHost = `preflight-skip-backoff-${randomUUID()}.example.com`
    const backoffUrl = (await addUrl(user.id, `https://${backoffHost}/page`))!
    await updateUrlHostname(backoffUrl.hostname.id, { is_crawlable: true })
    await createCrawler(user, { hostname_id: backoffUrl.hostname.id, crawler_type: 'fetch' })
    await openTestHostnameNetworkBackoff(backoffUrl.hostname.id)

    expect(
      await crawlUrl(robotsUrl.id, 0, new Set(), {
        dependencies: { isUrlCrawlable: async () => false },
      }),
    ).toBeNull()
    expect(
      await crawlUrl(noCrawlerUrl.id, 0, new Set(), {
        dependencies: { isUrlCrawlable: async () => true },
      }),
    ).toBeNull()
    expect(await crawlUrl(backoffUrl.id, 0, new Set())).toBeNull()

    for (const url of [robotsUrl, noCrawlerUrl, backoffUrl]) {
      const state = await readTestCrawlRefreshState(url.id)
      expect(state.last_fetch_succeeded_at).toBeNull()
      expect(state.last_fetch_failed_at).not.toBeNull()
    }

    // Skipped robots-disallowed URL leaves the healthy lane and is not immediately re-dispatched.
    expect(await dispatchCrawlUrlsPerHostname(robotsUrl.hostname.id)).toEqual({
      count: 0,
      hasMore: false,
    })
  })
})
