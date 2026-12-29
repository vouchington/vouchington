import { randomUUID } from 'node:crypto'
import { withTruncatedHttpResponseForTest } from '../../../test-helpers/truncated-http-response.mts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchRobotsTxtCached, isUrlCrawlable } from '../index.mts'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { insertTestDomainBlacklist, insertTestUrlHostname } from '@voucha/test-helpers'
import { addDomainsToBloomFilter } from '@services/urls-domains-blacklist/bloom-filter'
import {
  pinnedRobotsFetchResult,
  resolvePublicRobotsAddresses,
} from '../../../test-helpers/robots-pinned-fetch.mts'

const mockFetchWithTimeout = vi.fn<VitestLooseMock>()
const dependencies = {
  validateUrl: resolvePublicRobotsAddresses,
  fetchWithTimeout: mockFetchWithTimeout,
  isNetworkError: vi.fn<VitestLooseMock>(),
  isRetryableError: vi.fn<VitestLooseMock>(),
  readResponseBody: vi.fn<VitestLooseMock>(),
  retryDelayMs: 0,
}

function randomDomain() {
  return `test-robots-${Math.random().toString(36).slice(2)}.com`
}

function robotsResponse() {
  return { status: 200, statusText: 'OK', body: {} }
}

function isUrlCrawlableForTest(
  url: string,
  userAgent: string,
  options: { ignoreRobotsRules?: boolean } = {},
) {
  return isUrlCrawlable(url, userAgent, { ...options, dependencies })
}

function fetchRobotsTxtCachedForTest(domain: string) {
  return fetchRobotsTxtCached(domain, dependencies)
}

describe('isUrlCrawlable with ignoreRobotsRules', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns false when robots.txt disallows path and no ignoreRobotsRules flag', async () => {
    const domain = randomDomain()
    mockFetchWithTimeout.mockResolvedValue(pinnedRobotsFetchResult(robotsResponse()))
    dependencies.readResponseBody.mockResolvedValue('User-agent: *\nDisallow: /feeds/')

    const result = await isUrlCrawlableForTest(`https://${domain}/feeds/videos.xml`, 'Googlebot')

    expect(result).toBe(false)
  })

  it('returns true when robots.txt disallows path but ignoreRobotsRules=true', async () => {
    const domain = randomDomain()
    const result = await isUrlCrawlableForTest(`https://${domain}/feeds/videos.xml`, 'Googlebot', {
      ignoreRobotsRules: true,
    })

    expect(result).toBe(true)
    expect(mockFetchWithTimeout).not.toHaveBeenCalled()
  })

  it.each([
    ['blocked=true', { is_blocked: true } as const],
    ['crawlable=false', { is_crawlable: false } as const],
  ])('returns false for %s hostname even with ignoreRobotsRules=true', async (_, insert) => {
    const domain = randomDomain()
    await insertTestUrlHostname({ hostname: domain, ...insert })

    const result = await isUrlCrawlableForTest(`https://${domain}/feeds/videos.xml`, 'Googlebot', {
      ignoreRobotsRules: true,
    })

    expect(result).toBe(false)
    expect(mockFetchWithTimeout).not.toHaveBeenCalled()
  })

  it('respects the hard blacklist through the default dependency path', async () => {
    const domain = randomDomain()
    await insertTestDomainBlacklist(domain)
    await addDomainsToBloomFilter([domain])

    const result = await isUrlCrawlable(`https://${domain}/feeds/videos.xml`, 'Googlebot', {
      ignoreRobotsRules: true,
    })

    expect(result).toBe(false)
  })
})

describe('fetchRobotsTxtCached', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('retries retryable fetch errors before returning robots.txt content', async () => {
    const domain = randomDomain()
    const retryableError = new Error('temporary upstream failure')
    mockFetchWithTimeout
      .mockRejectedValueOnce(retryableError)
      .mockResolvedValueOnce(pinnedRobotsFetchResult(robotsResponse()))
    dependencies.isNetworkError.mockReturnValue(false)
    dependencies.isRetryableError.mockReturnValue(true)
    dependencies.readResponseBody.mockResolvedValue('User-agent: *\nAllow: /')

    const result = await fetchRobotsTxtCachedForTest(domain)

    expect(result).toBe('User-agent: *\nAllow: /')
    expect(dependencies.isRetryableError).toHaveBeenCalledWith(retryableError, undefined)
    expect(mockFetchWithTimeout).toHaveBeenCalledTimes(2)
  })

  it('returns complete disallow after exhausting 5xx retries', async () => {
    const domain = randomDomain()
    mockFetchWithTimeout.mockResolvedValue(
      pinnedRobotsFetchResult({
        status: 503,
        statusText: 'Service Unavailable',
        body: { cancel: () => Promise.resolve() },
      }),
    )
    dependencies.isNetworkError.mockReturnValue(false)
    dependencies.isRetryableError.mockReturnValue(false)

    const result = await fetchRobotsTxtCachedForTest(domain)

    expect(result).toBe('User-agent: *\nDisallow: /')
    expect(mockFetchWithTimeout).toHaveBeenCalledTimes(3)
  })

  it('returns a fresh Valkey cache hit without fetching', async () => {
    const domain = `${randomDomain()}.invalid`
    const cachedRobotsTxt = 'User-agent: *\nDisallow: /cached-only'
    const cache = new ValkeyCache({
      adminClearExclusion: 'Test probe only',
      prefix: 'urls-domains-robots',
      ttlSeconds: 60 * 60 * 24,
    })
    await cache.set(domain, cachedRobotsTxt)

    try {
      await expect(fetchRobotsTxtCached(domain)).resolves.toBe(cachedRobotsTxt)
      expect(mockFetchWithTimeout).not.toHaveBeenCalled()
    } finally {
      await cache.delete(domain)
    }
  })

  it.each([
    [300, 'Multiple Choices'],
    [304, 'Not Modified'],
  ])('throws for unusual HTTP status %i', async (status, statusText) => {
    const domain = randomDomain()
    mockFetchWithTimeout.mockResolvedValue(
      pinnedRobotsFetchResult({
        status,
        statusText,
        body: { cancel: () => Promise.resolve() },
      }),
    )
    dependencies.isNetworkError.mockReturnValue(false)
    dependencies.isRetryableError.mockReturnValue(false)

    await expect(fetchRobotsTxtCachedForTest(domain)).rejects.toThrow(
      `Failed to fetch robots.txt for ${domain}: ${status} ${statusText}`,
    )
    expect(mockFetchWithTimeout).toHaveBeenCalledTimes(1)
  })

  it('propagates retryable non-network errors after retries are exhausted', async () => {
    const domain = randomDomain()
    const retryableError = new Error('temporary upstream failure')
    mockFetchWithTimeout.mockRejectedValue(retryableError)
    dependencies.isNetworkError.mockReturnValue(false)
    dependencies.isRetryableError.mockReturnValue(true)

    await expect(fetchRobotsTxtCached(domain, dependencies)).rejects.toBe(retryableError)
    expect(mockFetchWithTimeout).toHaveBeenCalledTimes(3)
    expect(dependencies.readResponseBody).not.toHaveBeenCalled()
  })
})

describe('real terminated robots response bodies', () => {
  it('retries real terminated response bodies before disallowing the owned domain', async () => {
    const domain = `robots-${randomUUID()}.example.com`
    await withTruncatedHttpResponseForTest(
      `https://${domain}/robots.txt`,
      async (transport, requestCount) => {
        const result = await fetchRobotsTxtCached(domain, {
          validateUrl: resolvePublicRobotsAddresses,
          retryDelayMs: 0,
          fetchWithTimeout: async ({ url }) => ({
            response: await transport(url),
            responseSignal: new AbortController().signal,
          }),
        })
        expect(result).toBe('User-agent: *\nDisallow: /')
        expect(requestCount()).toBe(3)
      },
    )
  })
})
