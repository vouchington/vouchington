import { afterEach, describe, expect, it, vi } from 'vitest'
import { MockEventSource } from '@/test-helpers/lib/api/client/images'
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

  function allowSessionRenewal() {
    vi.stubGlobal('navigator', {
      locks: {
        request: async (_name: string, _options: unknown, callback: () => Promise<boolean>) =>
          callback(),
      },
    })
  }

  it('renews before replaying an import status read after access expiry', async () => {
    allowSessionRenewal()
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

  function startStream(initial: Response, recovery?: Response) {
    vi.useFakeTimers()
    const opened = vi.fn<(source: MockEventSource) => void>()
    vi.stubGlobal(
      'EventSource',
      class extends MockEventSource {
        constructor(url: string) {
          super(url)
          opened(this)
        }
      },
    )
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(initial)
    if (recovery) fetch.mockResolvedValueOnce(recovery)
    vi.stubGlobal('fetch', fetch)
    const progress = vi.fn<(progress: ImportProgress) => void>()
    const controller = new AbortController()
    return { sources: opened.mock.calls, fetch, progress, controller }
  }

  const pending = {
    batchId: 'import-1',
    completed: 0,
    failed: 0,
    skipped: 0,
    total: 2,
    done: false,
  }
  it('streams through initial replica lag and closes without another status read', async () => {
    const { sources, fetch, progress } = startStream(new Response(null, { status: 404 }))
    const result = streamImportProgress('import-1', progress)
    await vi.advanceTimersByTimeAsync(0)
    expect(sources[0]?.[0].url).toBe('/api/v1/imports/import-1/stream')
    sources[0]![0].emit('progress', pending)
    const terminal = { ...pending, completed: 1, skipped: 1, done: true }
    sources[0]![0].emit('progress', terminal)
    await result
    expect(progress.mock.calls).toEqual([[pending], [terminal]])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(sources[0]![0].closed).toBe(true)
  })
  async function streamToCompletion() {
    const { sources, fetch, progress, controller } = startStream(importResponse(pending))
    const completed = vi.fn<(value: unknown) => void>()
    const rejected = vi.fn<(err: unknown) => void>()
    const result = streamImportProgress('import-1', progress, controller.signal, completed).catch(
      rejected,
    )
    await vi.advanceTimersByTimeAsync(0)
    const finish = () => sources[0]![0].emit('progress', { ...pending, completed: 2, done: true })
    return { fetch, progress, controller, completed, rejected, result, finish }
  }

  it('recovers transient row-detail failures without reporting completion twice', async () => {
    const rows = [{ entity_id: 'feed' }]
    const { fetch, progress, completed, result, finish } = await streamToCompletion()
    fetch
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(Response.json({ ...(await importResponse().json()), rows }))
    finish()
    await vi.advanceTimersByTimeAsync(5000)
    await result
    expect(completed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ rows }))
    expect(progress).toHaveBeenCalledTimes(2)
  })

  it('surfaces the third row-detail failure', async () => {
    const { fetch, rejected, finish } = await streamToCompletion()
    fetch
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
    finish()
    await vi.advanceTimersByTimeAsync(5000)
    expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }))
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('bounds all row-detail attempts to five seconds even if a retry stalls', async () => {
    const { fetch, rejected, completed, finish } = await streamToCompletion()
    const stalled = Promise.withResolvers<Response>()
    fetch
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockReturnValueOnce(stalled.promise)
    finish()
    await vi.advanceTimersByTimeAsync(4999)
    expect(rejected).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(rejected).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Import progress timed out' }),
    )
    stalled.resolve(importResponse())
    await vi.advanceTimersByTimeAsync(0)
    expect(completed).not.toHaveBeenCalled()
  })

  it('ends the row-detail wait immediately on abort during session renewal', async () => {
    allowSessionRenewal()
    const { fetch, controller, rejected, completed, finish } = await streamToCompletion()
    const renewal = Promise.withResolvers<Response>()
    fetch
      .mockResolvedValueOnce(Response.json({ code: 'AUTH_REQUIRED' }, { status: 401 }))
      .mockReturnValueOnce(renewal.promise)
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch.mock.calls[2]?.[0]).toBe('/api/v1/session')
    controller.abort()
    await vi.advanceTimersByTimeAsync(0)
    const rejectedBeforeRenewal = rejected.mock.calls[0]?.[0]
    renewal.resolve(Response.json({ session: { uid: 'owner' } }))
    await vi.advanceTimersByTimeAsync(0)
    expect(rejectedBeforeRenewal).toMatchObject({ name: 'AbortError' })
    expect(completed).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('checks status once after a minute of silence and reuses the completed rows', async () => {
    const { sources, fetch, progress } = startStream(importResponse(pending), importResponse())
    const completed = vi.fn<(value: unknown) => void>()
    const result = streamImportProgress('import-1', progress, undefined, completed)
    await vi.advanceTimersByTimeAsync(50000)
    sources[0]![0].emit('progress', { ...pending, completed: 1 })
    await vi.advanceTimersByTimeAsync(59999)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(2)
    await result
    expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({ done: true }))
    expect(completed).toHaveBeenCalledOnce()
    expect(sources[0]![0].closed).toBe(true)
  })

  it('rejects after three consecutive transient recovery failures, resetting on success', async () => {
    const { sources, fetch, progress } = startStream(importResponse(pending))
    fetch
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(importResponse(pending))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
    const result = streamImportProgress('import-1', progress)
    result.catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    const source = sources[0]![0]
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(source.closed).toBe(false)
      source.emitConnectionError()
      await vi.advanceTimersByTimeAsync(0)
    }
    expect(source.closed).toBe(true)
    await expect(result).rejects.toMatchObject({ status: 503 })
  })

  it('ends the final wait even if the status request ignores cancellation', async () => {
    const { fetch, progress } = startStream(importResponse(pending))
    const stalled = Promise.withResolvers<Response>()
    fetch.mockReturnValueOnce(stalled.promise)
    const rejected = vi.fn<(err: unknown) => void>()
    const result = streamImportProgress('import-1', progress).catch(rejected)
    await vi.advanceTimersByTimeAsync(65000)
    expect(rejected).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Import progress timed out' }),
    )
    stalled.resolve(importResponse())
    await result
    await vi.advanceTimersByTimeAsync(0)
    expect(progress).toHaveBeenCalledTimes(1)
  })

  it('recovers missed completion on disconnect', async () => {
    const { sources, progress } = startStream(importResponse(pending), importResponse())
    const result = streamImportProgress('import-1', progress)
    await vi.advanceTimersByTimeAsync(0)
    sources[0]![0].emitConnectionError(true)
    await result
    expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({ done: true }))
    expect(sources[0]![0].closed).toBe(true)
  })
  it('reopens once after a closed stream and cancels the replacement', async () => {
    const { sources, progress, controller } = startStream(
      importResponse(pending),
      importResponse(pending),
    )
    const result = streamImportProgress('import-1', progress, controller.signal)
    result.catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    sources[0]![0].emitConnectionError(true)
    await vi.advanceTimersByTimeAsync(0)
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(sources[1]![0].closed).toBe(true)
  })
})
