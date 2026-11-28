import { describe, expect, it } from 'vitest'
import type { Job } from 'glide-mq'
import { randomUUID } from 'node:crypto'
import { insertTestUrl, insertTestUrlHostname } from '@voucha/test-helpers'
import { createEntityRelationCrawlObserver } from '@voucha/test-helpers/entity-relation-crawl-observer'
import { getTestHostnameRateLimitedUntil } from '@voucha/test-helpers/entities/url-hostname-network-backoff'
import { CrawlerNetworkError, CrawlerRateLimitError } from '@modules/on-error/errors'
import { backgroundCpu as crawlUrls } from '@queues/background-cpu/queues'
import { setDomainRateLimited } from '@services/crawls/domain-rate-limit'
import { buildCrawlerJobResult, handleCrawlerProcessorError } from './processors/outcomes.mts'
import { processCrawlerJob } from './processors.mts'
import type { CrawlBasic } from '@services/crawls/types'

describe('crawler processor', () => {
  it('returns null when crawl_url skips a local hostname before fetching', async () => {
    const hostname = `crawler-${randomUUID()}.local`
    const hostnameId = await insertTestUrlHostname({ hostname })
    const urlId = await insertTestUrl({ hostnameId, url: `http://${hostname}/path` })

    await expect(
      processCrawlerJob(makeJob('crawl.crawl_url', { url_id: urlId })),
    ).resolves.toBeNull()
  })

  it('accepts a crawl timeout override on crawl_url jobs', async () => {
    const hostname = `crawler-timeout-${randomUUID()}.local`
    const hostnameId = await insertTestUrlHostname({ hostname })
    const urlId = await insertTestUrl({ hostnameId, url: `http://${hostname}/path` })

    await expect(
      processCrawlerJob(makeJob('crawl.crawl_url', { url_id: urlId, crawl_timeout_ms: 10_000 })),
    ).resolves.toBeNull()
  })

  it('rejects malformed and unknown crawler jobs', async () => {
    await expect(processCrawlerJob(makeJob('crawl.crawl_url', {}))).rejects.toThrow(
      'Crawl URL job .url_id is required',
    )
    await expect(processCrawlerJob(makeJob('unexpected', {}))).rejects.toThrow(
      'Crawler job unexpected not found',
    )
  })

  it('completes rate-limited scheduled crawls, persists rate_limit_ends_at, and creates no delayed replacement job', async () => {
    const { hostnameId, urlId } = await createCrawlerUrlFixture('process-rate-limit')
    await using observer = createEntityRelationCrawlObserver(new Set([urlId]))
    await setDomainRateLimited(hostnameId, 60_000)

    await expect(
      processCrawlerJob(makeJob('crawl.crawl_url', { url_id: urlId }, { priority: 7 })),
    ).resolves.toEqual({
      rate_limited: true,
    })

    expect(observer.ownedPromises()).toHaveLength(0)
    const rateLimitEndsAt = await getTestHostnameRateLimitedUntil(hostnameId)
    expect(rateLimitEndsAt).toBeInstanceOf(Date)
    expect(rateLimitEndsAt!.getTime()).toBeGreaterThan(Date.now())
  })

  it('builds the worker result from a successful crawl', () => {
    expect(
      buildCrawlerJobResult({
        __entity_type: 'crawl',
        id: 'crawl-1',
        url_id: 'url-1',
        created_at: new Date(),
        hostname_crawler_configuration_id: 'crawler-1',
        last_modified_at: null,
        etag: null,
        html_sha256: null,
        html_snapshot_uploaded_at: null,
        request_headers: {},
        response_headers: {},
        response_status_code: 204,
        redirect_url_id: null,
        network_error: null,
        completed_at: new Date(),
        has_pending_embeddings: false,
        embeddings_generated_at: null,
        markdown: '',
        title: null,
        links: {},
        meta_tags: {},
        embed_metadata: null,
        embed_oembed_url: null,
        embed_oembed_resolved_at: null,
        language: null,
      } satisfies CrawlBasic),
    ).toEqual({
      url_id: 'url-1',
      crawl_id: 'crawl-1',
      response_status_code: 204,
    })
  })

  it('completes rate-limited errors without creating replacement jobs', async () => {
    const { urlId, url } = await createCrawlerUrlFixture('rate-limit')
    await using observer = createEntityRelationCrawlObserver(new Set([urlId]))

    await expect(
      handleCrawlerProcessorError(urlId, new CrawlerRateLimitError(url, 429, 10, 60_000)),
    ).resolves.toEqual({ rate_limited: true })

    expect(observer.ownedPromises()).toHaveLength(0)
  })

  it('enqueues same-host retry candidates for transient crawl failures', async () => {
    const { hostnameId, urlId, url } = await createCrawlerUrlFixture('retry-candidates')
    const candidateA = await insertTestUrl({ hostnameId, url: `${url}/a` })
    const candidateB = await insertTestUrl({ hostnameId, url: `${url}/b` })
    await using observer = createEntityRelationCrawlObserver(
      new Set([urlId, candidateA, candidateB]),
    )

    await expect(
      handleCrawlerProcessorError(urlId, new CrawlerNetworkError(url, 10, new Error('ECONNRESET'))),
    ).rejects.toThrow(CrawlerNetworkError)

    expect(observer.ownedPromises()).toHaveLength(1)
    const ownedJobs = (await Promise.all(observer.ownedPromises()))
      .flat()
      .filter(job => job != null)
    const waiting = (await Promise.all(ownedJobs.map(job => crawlUrls.getJob(job.id)))).filter(
      job => job != null,
    )
    expect(ownedJobs).toHaveLength(2)
    expect(waiting).toHaveLength(2)
    const queuedIds = waiting.map(job => (job.data as { url_id?: string }).url_id)
    expect(queuedIds).toContain(candidateA)
    expect(queuedIds).toContain(candidateB)
  })
})

function makeJob(
  name: string,
  data: Record<string, unknown>,
  opts: Partial<Job['opts']> = {},
): Job<Record<string, unknown>> {
  return { data, name, opts } as Job<Record<string, unknown>>
}

async function createCrawlerUrlFixture(label: string) {
  // Rate-limit calculation fetches robots.txt. `*.localhost` is loopback, so that fetch
  // stays inside the test network allowlist and does not leave the machine.
  const hostname = `crawler-${label}-${randomUUID()}.localhost`
  const hostnameId = await insertTestUrlHostname({ hostname })
  const url = `https://${hostname}/path`
  const urlId = await insertTestUrl({ hostnameId, url })
  return { hostname, hostnameId, url, urlId }
}
