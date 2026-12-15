import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { streamImportProgress, type ImportProgress } from '../import-stream'

function importResponse(overrides?: Partial<ImportProgress>): Response {
  const completed = overrides?.completed ?? 2
  const failed = overrides?.failed ?? 0
  const total = overrides?.total ?? 2
  const done = overrides?.done ?? true
  return Response.json({
    import: {
      id: overrides?.batchId ?? 'import-1',
      completed_rows: completed,
      failed_rows: failed + (overrides?.skipped ?? 0),
      skipped_rows: overrides?.skipped ?? 0,
      total_rows: total,
      pending_rows: done ? 0 : total - completed - failed,
      completed_at: done ? '2026-05-31T00:00:00.000Z' : null,
    },
    rows: [],
  })
}

describe('streamImportProgress', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  it('calls onProgress with status endpoint progress', async () => {
    vi.stubGlobal('fetch', vi.fn<VitestLooseMock>().mockResolvedValue(importResponse()))

    const received = vi.fn<(progress: ImportProgress) => void>()
    await streamImportProgress('import-1', received)

    expect(received.mock.calls.map(([value]) => value)).toEqual([
      { batchId: 'import-1', completed: 2, failed: 0, skipped: 0, total: 2, done: true },
    ])
  })

  it('separates follow-limit skips from failures in terminal progress', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(importResponse({ completed: 1, failed: 1, skipped: 2, total: 4 })),
    )
    const received = vi.fn<(progress: ImportProgress) => void>()
    await streamImportProgress('import-1', received)
    expect(received.mock.calls.map(([value]) => value)).toEqual([
      { batchId: 'import-1', completed: 1, failed: 1, skipped: 2, total: 4, done: true },
    ])
  })

  it('renews before replaying an import status poll after access expiry', async () => {
    vi.stubGlobal('navigator', {
      locks: {
        request: async (_name: string, _options: unknown, callback: () => Promise<boolean>) =>
          callback(),
      },
    })
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ code: 'AUTH_REQUIRED' }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ session: { uid: 'owner' } }))
      .mockResolvedValueOnce(importResponse())
    vi.stubGlobal('fetch', mockFetch)

    const progress = vi.fn<(value: ImportProgress) => void>()
    await streamImportProgress('import-1', progress)

    expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/my/import/rss-feeds/import-1',
      '/api/v1/session',
      '/api/v1/my/import/rss-feeds/import-1',
    ])
    expect(mockFetch.mock.calls[2]?.[1]).toBe(mockFetch.mock.calls[0]?.[1])
    expect(progress).toHaveBeenCalledTimes(1)
  })

  it('throws ApiError on a non-transient response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<VitestLooseMock>().mockResolvedValue(new Response('Forbidden', { status: 403 })),
    )

    await expect(streamImportProgress('import-1', () => {})).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
    } satisfies Partial<ApiError>)
  })

  it('retries a first-poll 404 while the import reaches the read replica', async () => {
    vi.useFakeTimers()
    const firstPoll = Promise.withResolvers<void>()
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () => {
        firstPoll.resolve()
        return new Response('Not Found', { status: 404 })
      })
      .mockResolvedValueOnce(importResponse())
    vi.stubGlobal('fetch', mockFetch)

    const received = vi.fn<(progress: ImportProgress) => void>()
    const promise = streamImportProgress('import-1', received)
    const handled = promise.catch((err: unknown) => err)
    await firstPoll.promise
    await vi.advanceTimersByTimeAsync(2000)
    await expect(handled).resolves.toBeUndefined()

    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(received.mock.calls.map(([value]) => value)).toEqual([
      { batchId: 'import-1', completed: 2, failed: 0, skipped: 0, total: 2, done: true },
    ])
  })

  it('rejects a second-poll 404 after retrying the first 404', async () => {
    vi.useFakeTimers()
    const firstPoll = Promise.withResolvers<void>()
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () => {
        firstPoll.resolve()
        return new Response('Not Found', { status: 404 })
      })
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
    vi.stubGlobal('fetch', mockFetch)

    const promise = streamImportProgress('import-1', () => {})
    const handled = promise.catch((err: unknown) => err)
    await firstPoll.promise
    await vi.advanceTimersByTimeAsync(2000)

    await expect(handled).resolves.toMatchObject({ name: 'ApiError', status: 404 })
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('uses the import id in the fetch URL', async () => {
    const mockFetch = vi.fn<VitestLooseMock>().mockResolvedValue(importResponse())
    vi.stubGlobal('fetch', mockFetch)

    await streamImportProgress('test-import-id-123', () => {})

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/my/import/rss-feeds/test-import-id-123'),
      expect.any(Object),
    )
  })

  it('continues polling until a later status response completes', async () => {
    vi.useFakeTimers()
    const mockFetch = vi
      .fn<VitestLooseMock>()
      .mockResolvedValueOnce(importResponse({ completed: 1, total: 2, done: false }))
      .mockResolvedValueOnce(importResponse({ completed: 2, total: 2, done: true }))
    vi.stubGlobal('fetch', mockFetch)

    const received = vi.fn<(progress: ImportProgress) => void>()
    const firstProgress = Promise.withResolvers<void>()
    const promise = streamImportProgress('import-1', progress => {
      received(progress)
      firstProgress.resolve()
    })

    await firstProgress.promise
    expect(received.mock.calls.map(([value]) => value)).toEqual([
      { batchId: 'import-1', completed: 1, failed: 0, skipped: 0, total: 2, done: false },
    ])

    await vi.advanceTimersByTimeAsync(2000)
    await promise

    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(received.mock.calls.map(([value]) => value)).toEqual([
      { batchId: 'import-1', completed: 1, failed: 0, skipped: 0, total: 2, done: false },
      { batchId: 'import-1', completed: 2, failed: 0, skipped: 0, total: 2, done: true },
    ])
  })

  it('rejects with AbortError when aborted during interval polling', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi
        .fn<VitestLooseMock>()
        .mockResolvedValue(importResponse({ completed: 0, total: 1, done: false })),
    )
    const controller = new AbortController()
    const polled = Promise.withResolvers<void>()

    const promise = streamImportProgress(
      'import-1',
      () => {
        polled.resolve()
      },
      controller.signal,
    )
    const promiseRejection = promise.catch((err: unknown) => err)
    await polled.promise
    expect(fetch).toHaveBeenCalledTimes(1)

    controller.abort()

    await expect(promiseRejection).resolves.toMatchObject({ name: 'AbortError' })
  })

  it('rides out transient poll failures and completes', async () => {
    vi.useFakeTimers()
    const mockFetch = vi
      .fn<VitestLooseMock>()
      .mockResolvedValueOnce(importResponse({ completed: 0, total: 1, done: false }))
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(importResponse({ completed: 1, total: 1, done: true }))
    vi.stubGlobal('fetch', mockFetch)

    const polled = Promise.withResolvers<void>()
    const promise = streamImportProgress('import-1', () => {
      polled.resolve()
    })
    await polled.promise
    expect(mockFetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(6000)
    await promise

    expect(mockFetch).toHaveBeenCalledTimes(4)
  })

  it('rejects when an interval poll fails repeatedly', async () => {
    vi.useFakeTimers()
    const mockFetch = vi
      .fn<VitestLooseMock>()
      .mockResolvedValueOnce(importResponse({ completed: 0, total: 1, done: false }))
      .mockResolvedValueOnce(new Response('server error', { status: 503 }))
      .mockResolvedValueOnce(new Response('server error', { status: 503 }))
      .mockResolvedValueOnce(new Response('server error', { status: 503 }))
    vi.stubGlobal('fetch', mockFetch)

    const polled = Promise.withResolvers<void>()
    const promise = streamImportProgress('import-1', () => {
      polled.resolve()
    })
    let caughtError: unknown
    const handledPromise = promise.catch((err: unknown) => {
      caughtError = err
    })
    await polled.promise
    expect(mockFetch).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(6000)
    await handledPromise

    expect(mockFetch).toHaveBeenCalledTimes(4)
    expect(caughtError).toMatchObject({
      name: 'ApiError',
      status: 503,
    } satisfies Partial<ApiError>)
  })

  it('rejects immediately on a non-transient poll failure', async () => {
    vi.useFakeTimers()
    const mockFetch = vi
      .fn<VitestLooseMock>()
      .mockResolvedValueOnce(importResponse({ completed: 0, total: 1, done: false }))
      .mockResolvedValueOnce(new Response('gone', { status: 404 }))
    vi.stubGlobal('fetch', mockFetch)

    const polled = Promise.withResolvers<void>()
    const promise = streamImportProgress('import-1', () => {
      polled.resolve()
    })
    const handled = promise.catch((err: unknown) => err)
    await polled.promise
    expect(mockFetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)

    await expect(handled).resolves.toMatchObject({ status: 404 })
  })
})
