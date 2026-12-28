import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSafeFetch } = vi.hoisted(() => ({ mockSafeFetch: vi.fn<VitestLooseMock>() }))

vi.mock<typeof import('ssrf-guard/node')>(import('ssrf-guard/node'), async importOriginal => ({
  ...(await importOriginal<typeof import('ssrf-guard/node')>()),
  safeFetch: mockSafeFetch,
}))

import { UnsafeUrlError } from 'ssrf-guard/node'
import { TEST_SIDELOAD_SIGNING_KEY } from '@ts-shared/url-signing/test-key'
import {
  createChapterItemFactory,
  CHAPTERS_URL,
  jsonResponse,
  withUrl,
} from '@voucha/test-helpers/rss-chapters'
import { sentryCaptureExceptionMock } from '../../test-helpers/vitest.setup.sentry-mock.mts'
import { softDeleteTestRssFeedItem } from '@voucha/test-helpers/entities/url-ranking'
import { getAnonymousCacheGeneration } from '@services/entity-cache/anonymous-cache-generation'
import { invalidateRssFeedItemsStrict } from '@services/entity-cache/invalidate-rss-feed-items'
import { createRequest } from '@voucha/test-helpers/api/server'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { getPodcastEpisodeChaptersById } from './chapters.mts'

let makeItem: Awaited<ReturnType<typeof createChapterItemFactory>>
function capturedErrors(): Error[] {
  return sentryCaptureExceptionMock.mock.calls.map(([captured]) => captured as Error)
}

describe('getPodcastEpisodeChaptersById', () => {
  beforeAll(async () => {
    vi.stubEnv('IMAGE_ORIGIN', 'https://images.example.com/')
    vi.stubEnv('VOUCHA_SIDELOAD_SIGNING_KEYS', TEST_SIDELOAD_SIGNING_KEY)
    makeItem = await createChapterItemFactory()
  })

  beforeEach(() => {
    mockSafeFetch.mockReset()
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('returns [] for missing items without fetching', async () => {
    await expect(getPodcastEpisodeChaptersById(randomUUID())).resolves.toEqual([])
    expect(mockSafeFetch).not.toHaveBeenCalled()
  })

  it('returns [] for non-HTTPS chapter URLs without fetching', async () => {
    const itemId = await makeItem({
      chapters_url: 'http://chapters.example.com/episode.json',
      chapters_type: 'application/json',
    })

    await expect(getPodcastEpisodeChaptersById(itemId)).resolves.toEqual([])
    expect(mockSafeFetch).not.toHaveBeenCalled()
  })

  it('returns [] for unsupported and non-string chapter types without fetching', async () => {
    for (const chaptersType of ['text/plain', 123]) {
      const itemId = await makeItem({ chapters_url: CHAPTERS_URL, chapters_type: chaptersType })

      await expect(getPodcastEpisodeChaptersById(itemId)).resolves.toEqual([])
    }
    expect(mockSafeFetch).not.toHaveBeenCalled()
  })

  it('accepts missing chapter types for feed compatibility', async () => {
    const itemId = await makeItem({ chapters_url: CHAPTERS_URL })
    mockSafeFetch.mockResolvedValue(jsonResponse([{ startTime: 0, title: 'Intro' }]))

    await expect(getPodcastEpisodeChaptersById(itemId)).resolves.toEqual([
      expect.objectContaining({ title: 'Intro' }),
    ])
    expect(mockSafeFetch).toHaveBeenCalledOnce()
  })

  it('uses safeFetch for HTTPS-only SSRF-guarded redirects and normalizes chapter JSON', async () => {
    const itemId = await makeItem({
      chapters_url: CHAPTERS_URL,
      chapters_type: 'application/json+chapters',
    })
    mockSafeFetch.mockResolvedValue(
      jsonResponse([{ startTime: 0, title: 'Intro' }], 'https://cdn.example.com/episode.json'),
    )

    const chapters = await getPodcastEpisodeChaptersById(itemId)

    expect(chapters).toEqual([expect.objectContaining({ title: 'Intro' })])
    expect(mockSafeFetch).toHaveBeenCalledExactlyOnceWith(
      CHAPTERS_URL,
      expect.objectContaining({
        headers: { Accept: 'application/json, application/*+json;q=0.9, */*;q=0.1' },
        allowedProtocols: ['https:'],
        maxRedirects: 5,
      }),
    )
  })

  it('normalizes, sideloads, and caps chapter JSON', async () => {
    const itemId = await makeItem({
      chapters_url: CHAPTERS_URL,
      chapters_type: 'application/json+chapters',
    })
    mockSafeFetch.mockResolvedValue(
      jsonResponse({
        chapters: [
          { startTime: 50, title: 'B', toc: false },
          { startTime: 10, title: 'A', image: 'https://example.com/a.jpg' },
          ...Array.from({ length: 200 }, (_, index) => ({ startTime: index + 100, title: 'C' })),
        ],
      }),
    )

    const chapters = await getPodcastEpisodeChaptersById(itemId)

    expect(chapters).toHaveLength(200)
    expect(chapters?.slice(0, 2)).toEqual([
      expect.objectContaining({
        start_seconds: 10,
        end_seconds: 50,
        title: 'A',
        image_url: expect.stringMatching(/^https:\/\/images\.example\.com\/sideload\//),
        is_visible: true,
      }),
      expect.objectContaining({
        start_seconds: 50,
        end_seconds: 100,
        title: 'B',
        image_url: null,
        is_visible: false,
      }),
    ])
  })

  it('shares a successful download and retries after an upstream failure', async () => {
    const itemId = await makeItem({ chapters_url: CHAPTERS_URL })
    const generation = await getAnonymousCacheGeneration()
    mockSafeFetch
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(async () => jsonResponse({ chapters: [] }))
    const read = () => getPodcastEpisodeChaptersById(itemId)
    await expect(settleCacheFills(read)).resolves.toBeNull()
    await expect(settleCacheFills(read)).resolves.toEqual([])
    await expect(Promise.all([read(), read()])).resolves.toEqual([[], []])
    const stableGeneration = generation === (await getAnonymousCacheGeneration())
    expect(mockSafeFetch.mock.calls.length).toBeLessThanOrEqual(stableGeneration ? 2 : 4)
  })

  it.each([
    ['not found', () => new Response(null, { status: 404 })],
    ['gone', () => new Response(null, { status: 410 })],
    ['invalid JSON', () => new Response('not json')],
    ['oversized file', () => jsonResponse(['x'.repeat(256 * 1024)])],
    [
      'unsafe redirect',
      () => {
        throw new UnsafeUrlError('https://localhost/', 'hostname not allowed')
      },
    ],
  ] as const)(
    'suppresses repeat downloads for %s without sharing an HTTP success',
    async (reason, fail) => {
      const itemId = await makeItem({ chapters_url: CHAPTERS_URL })
      const path = `/api/v1/podcast-episodes/${itemId}/chapters`
      const generation = await getAnonymousCacheGeneration()
      mockSafeFetch.mockImplementation(async () => fail())
      const agent = createRequest()
      const read = async () => agent.get(path).expect(200)
      const first = await settleCacheFills(read)
      expect(capturedErrors().map(error => error.name)).toEqual(
        reason === 'invalid JSON' ? ['SyntaxError'] : [],
      )
      const second = await read()
      for (const response of [first, second]) {
        expect(response.headers['cache-control']).toBe('private, no-store')
        expect(response.body).toEqual({ chapters: [] })
      }
      const stableGeneration = generation === (await getAnonymousCacheGeneration())
      expect(mockSafeFetch).toHaveBeenCalled()
      expect(mockSafeFetch.mock.calls.length).toBeLessThanOrEqual(stableGeneration ? 1 : 2)
    },
  )

  it.each([
    ['service unavailable', () => new Response(null, { status: 503 })],
    ['rate limited', () => new Response(null, { status: 429 })],
    ['publisher error object', () => jsonResponse({ error: 'try later' })],
    ['invalid chapter list', () => jsonResponse({ chapters: null })],
  ] as const)('keeps %s out of both caches and admits recovery', async (_, fail) => {
    const itemId = await makeItem({ chapters_url: CHAPTERS_URL })
    const path = `/api/v1/podcast-episodes/${itemId}/chapters`
    mockSafeFetch
      .mockResolvedValueOnce(fail())
      .mockResolvedValueOnce(jsonResponse([{ startTime: 0, title: 'Intro' }]))
    const agent = createRequest()
    const failure = await agent.get(path).expect(200)
    expect(failure.headers['cache-control']).toBe('private, no-store')
    expect(failure.body).toEqual({ chapters: [] })
    const recovery = await agent.get(path).expect(200)
    expect(recovery.headers['cache-control']).toBe('public')
    expect(recovery.body.chapters).toEqual([expect.objectContaining({ title: 'Intro' })])
  })

  it('does not reuse downloaded chapters after item removal', async () => {
    const id = await makeItem({ chapters_url: CHAPTERS_URL })
    mockSafeFetch.mockResolvedValueOnce(jsonResponse([{ startTime: 0, title: 'Intro' }]))
    const read = () => getPodcastEpisodeChaptersById(id)
    await expect(settleCacheFills(read)).resolves.toHaveLength(1)
    await softDeleteTestRssFeedItem(id)
    await invalidateRssFeedItemsStrict(id)
    await expect(read()).resolves.toEqual([])
    expect(mockSafeFetch).toHaveBeenCalledOnce()
  })

  it('returns null and cancels the body for non-2xx responses', async () => {
    const itemId = await makeItem({ chapters_url: CHAPTERS_URL })
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true
      },
    })
    mockSafeFetch.mockResolvedValue(withUrl(new Response(body, { status: 503 }), CHAPTERS_URL))

    await expect(getPodcastEpisodeChaptersById(itemId)).resolves.toBeNull()
    expect(cancelled).toBe(true)
  })

  it('aborts the safe fetch when the chapter deadline expires', async () => {
    const itemId = await makeItem({ chapters_url: CHAPTERS_URL })
    const fetchStarted = Promise.withResolvers<AbortSignal>()
    mockSafeFetch.mockImplementation(
      (_url: string, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          fetchStarted.resolve(options.signal)
          // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- AbortSignal.reason is an arbitrary value owned by the signal.
          options.signal.addEventListener('abort', () => reject(options.signal.reason))
        }),
    )
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    try {
      const chaptersPromise = getPodcastEpisodeChaptersById(itemId)
      const signal = await fetchStarted.promise
      await vi.advanceTimersByTimeAsync(5000)

      await expect(chaptersPromise).resolves.toBeNull()
      expect(signal.aborted).toBe(true)
      expect(capturedErrors().map(error => error.message)).toEqual([
        `Chapter fetch timed out for ${CHAPTERS_URL}`,
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('aborts the body reader and reports a chapter timeout', async () => {
    const itemId = await makeItem({ chapters_url: CHAPTERS_URL })
    const fetched = Promise.withResolvers<void>()
    mockSafeFetch.mockImplementation(() => {
      fetched.resolve()
      return Promise.resolve(withUrl(new Response(new ReadableStream<Uint8Array>()), CHAPTERS_URL))
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    try {
      const chaptersPromise = getPodcastEpisodeChaptersById(itemId)
      await fetched.promise
      await vi.advanceTimersByTimeAsync(5000)

      await expect(chaptersPromise).resolves.toBeNull()
      expect(capturedErrors().map(error => error.message)).toEqual([
        `Chapter fetch timed out for ${CHAPTERS_URL}`,
      ])
    } finally {
      vi.useRealTimers()
    }
  })
})
