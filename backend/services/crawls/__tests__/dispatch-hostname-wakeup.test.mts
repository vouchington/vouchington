import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { backgroundCpu as crawlUrls } from '@queues/background-cpu/queues'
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
import { dispatchCrawlUrlsPerHostname } from '../dispatch-per-hostname.mts'
import { getCrawlHostnameCandidates } from '../hostname-dispatch-candidates.mts'

function readOneHostnameCandidate(bucketDays: number, sweepStartedAt = new Date().toISOString()) {
  return getCrawlHostnameCandidates(
    { sweepStartedAt, rangeLimit: 1, afterBucketDays: bucketDays - 1, bucketDays },
    1,
  )
}

describe('hostname dispatch wakeups', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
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
})
