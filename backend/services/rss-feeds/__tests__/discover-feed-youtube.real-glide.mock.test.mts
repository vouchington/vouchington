import { randomUUID } from 'node:crypto'
import dns from 'node:dns'
import { readFileSync } from 'node:fs'
import { Queue, QueueEvents, type Job } from 'glide-mq'
import { describe, expect, it, vi } from 'vitest'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { CrawlerResponseSizeExceededError } from '@modules/on-error/errors'
import { BACKGROUND_CPU_QUEUE_NAME as CRAWL_URLS_QUEUE_NAME } from '@queues/background-cpu/config'
import { IMPORTS_PROCESS_USER_RSS_FEED_IMPORT_ROW_JOB } from '@queues/background/enqueues/imports-jobs'
import { background } from '@queues/background/queues'
import { createTestUser, getRssFeedTypeForTest, WEB_PROVENANCE } from '@voucha/test-helpers'
import { MockAgent, withMockAgentDefaultFetchForTest } from '@voucha/test-helpers/provider-http'
import { waitForEmitterEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { createRssFeedImportBatchForTest } from '@voucha/test-helpers/rss-feed-import-batches'
import {
  getFirstRssFeedImportRowId,
  getRssFeedImportDiscoveriesForTest,
} from '@voucha/test-helpers/rss-feed-import-rows'
import { processCrawlerJob } from '../../../workers/crawler/processors.mts'
import { createSourceFromUrl } from '../create-source.mts'
import { discoverFeedUrlFromHtml } from '../discover-feed.mts'
import { RssFeedDiscoveryPendingError } from '../discovery-pending.mts'
import { resumeRssFeedImportPageDiscovery } from '../read-discovery-outcome.mts'

vi.hoisted(() => {
  const url = new URL(process.env.VALKEY_URL || 'redis://localhost:6379')
  url.pathname = String(crypto.getRandomValues(new Uint32Array(1))[0])
  vi.stubEnv('VALKEY_WORKER_QUEUE_URL', url.toString())
})
vi.mock<typeof import('glide-mq')>(import('glide-mq'), importOriginal => importOriginal())

const YOUTUBE_FIXTURE_TEMPLATE = readFileSync(
  new URL('./fixtures/youtube-channel-page.html', import.meta.url),
  'utf8',
)
const AWS_EMULATOR_ORIGINS = process.env.AWS_ENDPOINT_URL
  ? [new URL(process.env.AWS_ENDPOINT_URL).origin]
  : []
const QUEUE_OPTS = { connection: workerQueueConnection, prefix: workerQueuePrefix }

function buildLargeYouTubeChannelHtml(channelId: string, title: string): string {
  return YOUTUBE_FIXTURE_TEMPLATE.replaceAll('__CHANNEL_ID__', channelId)
    .replaceAll('__TITLE__', title)
    .replace('__HEAD_PADDING__', 'x'.repeat(270 * 1024))
    .replace('__BODY_PADDING__', 'x'.repeat(40 * 1024))
}

function buildYouTubeAtomFeedXml(channelId: string, title: string, suffix: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">' +
    `<title>${title}</title><link rel="alternate" href="https://www.youtube.com/channel/${channelId}"/>` +
    `<entry><id>yt:video:${suffix}</id><yt:videoId>${suffix}</yt:videoId><title>Video ${suffix}</title>` +
    `<link rel="alternate" href="https://www.youtube.com/watch?v=${suffix}"/>` +
    '<published>2026-12-01T00:00:00+00:00</published><updated>2026-12-01T00:00:00+00:00</updated></entry></feed>'
  )
}

function mockPublicDnsForHostnames(hostnames: ReadonlySet<string>) {
  const originalLookup = dns.promises.lookup
  return vi.spyOn(dns.promises, 'lookup').mockImplementation(
    vi.fn<VitestLooseMock>(async (requestedHostname: string, options?: unknown) => {
      if (hostnames.has(requestedHostname)) {
        const address = { address: '93.184.216.34', family: 4 }
        return typeof options === 'object' &&
          options !== null &&
          'all' in options &&
          options.all === true
          ? [address]
          : address
      }
      return Reflect.apply(originalLookup, dns.promises, [requestedHostname, options])
    }),
  )
}

async function removeImportContinuations(rowId: string): Promise<void> {
  const continuations = await background.searchJobs({
    name: IMPORTS_PROCESS_USER_RSS_FEED_IMPORT_ROW_JOB.name,
    data: { rowId },
    limit: 5,
  })
  for (const continuation of continuations) await continuation.remove()
}

async function runDiscoveryCrawlForFixture(options: {
  pageUrl: string
  origin: string
  path: string
  html: string
}) {
  const user = await createTestUser()
  const submitted = await createRssFeedImportBatchForTest(user, WEB_PROVENANCE, [options.pageUrl])
  const rowId = await getFirstRssFeedImportRowId(submitted.import.id)
  const queue = new Queue(CRAWL_URLS_QUEUE_NAME, QUEUE_OPTS)
  const events = new QueueEvents(CRAWL_URLS_QUEUE_NAME, QUEUE_OPTS)
  const agent = new MockAgent()
  agent.disableNetConnect()
  agent
    .get(options.origin)
    .intercept({ path: options.path, method: 'GET' })
    .reply(200, options.html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
  let ownedJob: Job | undefined
  try {
    await events.waitUntilReady()
    const added = waitForEmitterEvent<{ jobId: string }>(events, 'added')
    let discoveryError: unknown
    try {
      await discoverFeedUrlFromHtml(options.pageUrl, rowId)
    } catch (err) {
      discoveryError = err
    }
    if (!(discoveryError instanceof RssFeedDiscoveryPendingError)) throw discoveryError
    const { jobId } = await added
    const job = await queue.getJob(jobId)
    if (!job) throw new Error('Expected discovery crawl job')
    ownedJob = job
    let crawlError: unknown
    try {
      await withMockAgentDefaultFetchForTest(
        agent,
        () =>
          processCrawlerJob(job, {
            resolveDnsCanary: async () => undefined,
            resolveSafeCrawlerAddresses: async () => [{ address: '93.184.216.34', family: 4 }],
          }),
        AWS_EMULATOR_ORIGINS,
      )
    } catch (err) {
      crawlError = err
    }
    agent.assertNoPendingInterceptors()
    return {
      rowId,
      maxResponseSizeBytes: job.data.max_response_size_bytes as number | undefined,
      crawlError,
    }
  } finally {
    await removeImportContinuations(rowId)
    if (ownedJob) await ownedJob.remove()
    await events.close()
    await queue.close()
    await agent.close()
  }
}

describe('YouTube channel feed discovery and resolution', () => {
  it.each([
    { label: '@handle', buildPath: (suffix: string) => `/@handle-${suffix}` },
    { label: '/c/name', buildPath: (suffix: string) => `/c/channel-${suffix}` },
    { label: '/user/name', buildPath: (suffix: string) => `/user/legacy-${suffix}` },
  ])('discovers the RSS feed link past 256 KiB for YouTube $label URLs', async ({ buildPath }) => {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
    const channelId = `UC${suffix}1234567890`
    const pagePath = buildPath(suffix)
    const pageUrl = `https://www.youtube.com${pagePath}`
    const expectedFeedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`
    const html = buildLargeYouTubeChannelHtml(channelId, `Channel ${suffix}`)
    const feedLinkOffset = html.indexOf('feeds/videos.xml')
    expect(feedLinkOffset).toBeGreaterThan(-1)
    expect(Buffer.byteLength(html.slice(0, feedLinkOffset))).toBeGreaterThan(256 * 1024)

    const { rowId, maxResponseSizeBytes, crawlError } = await runDiscoveryCrawlForFixture({
      pageUrl,
      origin: 'https://www.youtube.com',
      path: pagePath,
      html,
    })

    expect(crawlError).toBeUndefined()
    expect(maxResponseSizeBytes).toBe(4 * 1024 * 1024)
    expect(await getRssFeedImportDiscoveriesForTest(rowId)).toMatchObject([
      { discovery_url: pageUrl, discovered_feed_url: expectedFeedUrl, failed_at: null },
    ])
    await expect(resumeRssFeedImportPageDiscovery(pageUrl, rowId)).resolves.toEqual({
      kind: 'redirect',
      location: expectedFeedUrl,
      isPermanent: false,
    })
  })

  it('keeps the 256 KiB discovery cap for non-YouTube pages', async () => {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
    const hostname = `non-youtube-${suffix}.example.com`
    const html = buildLargeYouTubeChannelHtml(`UC${suffix}1234567890`, `Blog ${suffix}`)

    const { maxResponseSizeBytes, crawlError } = await runDiscoveryCrawlForFixture({
      pageUrl: `https://${hostname}/blog`,
      origin: `https://${hostname}`,
      path: '/blog',
      html,
    })

    expect(maxResponseSizeBytes).toBe(256 * 1024)
    expect(crawlError).toBeInstanceOf(CrawlerResponseSizeExceededError)
  })

  it('creates video sources for /channel/UC... without an HTML fetch and keeps direct feed URLs working', async () => {
    const channelSuffix = randomUUID().replaceAll('-', '').slice(0, 12)
    const channelId = `UC${channelSuffix}1234567890`
    const feedSuffix = randomUUID().replaceAll('-', '').slice(0, 12)
    const directChannelFeedId = `UC${feedSuffix}1234567890`

    const user = await createTestUser()
    const agent = new MockAgent()
    agent.disableNetConnect()
    const youtubePool = agent.get('https://www.youtube.com')
    youtubePool
      .intercept({ path: '/feeds/videos.xml', query: { channel_id: channelId }, method: 'GET' })
      .reply(200, buildYouTubeAtomFeedXml(channelId, `Channel ${channelSuffix}`, channelSuffix), {
        headers: { 'content-type': 'application/atom+xml; charset=utf-8' },
      })
    youtubePool
      .intercept({
        path: '/feeds/videos.xml',
        query: { channel_id: directChannelFeedId },
        method: 'GET',
      })
      .reply(200, buildYouTubeAtomFeedXml(directChannelFeedId, `Feed ${feedSuffix}`, feedSuffix), {
        headers: { 'content-type': 'application/atom+xml; charset=utf-8' },
      })

    const lookupSpy = mockPublicDnsForHostnames(new Set(['www.youtube.com']))
    try {
      const fromChannelUrl = await withMockAgentDefaultFetchForTest(agent, () =>
        createSourceFromUrl(user, WEB_PROVENANCE, `https://www.youtube.com/channel/${channelId}`, {
          follow: false,
        }),
      )
      expect(fromChannelUrl.status).toBe('created')
      expect(await getRssFeedTypeForTest(fromChannelUrl.rss_feed_id)).toBe('video')

      const fromFeedUrl = await withMockAgentDefaultFetchForTest(agent, () =>
        createSourceFromUrl(
          user,
          WEB_PROVENANCE,
          `https://www.youtube.com/feeds/videos.xml?channel_id=${directChannelFeedId}`,
          { follow: false },
        ),
      )
      expect(fromFeedUrl.status).toBe('created')
      expect(await getRssFeedTypeForTest(fromFeedUrl.rss_feed_id)).toBe('video')

      agent.assertNoPendingInterceptors()
    } finally {
      lookupSpy.mockRestore()
      await agent.close()
    }
  })
})
