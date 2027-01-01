import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: {
        get: vi.fn<VitestLooseMock>(),
        post: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import {
  ImageBlockedError,
  ImageProcessingTimeoutError,
  POLL_INTERVAL_MS,
  pollImageUntilUploaded,
} from '../images'
import { ApiError } from '@vouchington/api-client'
import {
  flushMicrotasks,
  makeState,
  MockEventSource,
} from '../../../../test-helpers/lib/api/client/images'

const opened = vi.fn<(source: MockEventSource) => void>()
const mockGet = vi.mocked(clientApi.get)

describe('images', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'EventSource',
      class extends MockEventSource {
        constructor(url: string) {
          super(url)
          opened(this)
        }
      },
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  describe('pollImageUntilUploaded', () => {
    it('waits when the image upload is complete but moderation is pending until ready', async () => {
      mockGet.mockResolvedValueOnce({
        upload_state: makeState({ upload_status: 'complete', ready: false }),
      })
      const promise = pollImageUntilUploaded('img-1', { timeoutMs: 5000 })
      await vi.advanceTimersByTimeAsync(0)
      expect(opened.mock.calls[0]![0].url).toBe('/api/v1/images/img-1/state/stream')
      opened.mock.calls[0]![0].emit('state', makeState({ upload_status: 'complete', ready: true }))
      const result = await promise
      expect(result.upload_status).toBe('complete')
      expect(result.ready).toBe(true)
    })

    it('resolves when the image is already ready even if upload status lags', async () => {
      mockGet.mockResolvedValueOnce({
        upload_state: makeState({ upload_status: 'processing', ready: true }),
      })
      const result = await pollImageUntilUploaded('img-1', { timeoutMs: 5000 })
      expect(result.ready).toBe(true)
    })

    it('waits through processing states then resolves on upload completion', async () => {
      mockGet.mockResolvedValueOnce({ upload_state: makeState() })
      const promise = pollImageUntilUploaded('img-1', { timeoutMs: 5000 })
      await vi.advanceTimersByTimeAsync(0)
      expect(opened.mock.calls[0]![0].url).toBe('/api/v1/images/img-1/state/stream')
      opened.mock.calls[0]![0].emit('state', makeState({ upload_status: 'complete', ready: true }))
      const result = await promise
      expect(result.upload_status).toBe('complete')
      expect(result.ready).toBe(true)
    })

    it('honors Retry-After on 429 responses while polling upload completion', async () => {
      mockGet
        .mockRejectedValueOnce(new ApiError('rate limited', 429, { retry_after: 4 }))
        .mockResolvedValueOnce({
          upload_state: makeState({ upload_status: 'complete', ready: true }),
        })

      const promise = pollImageUntilUploaded('img-1', { timeoutMs: 10_000 })
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
      expect(mockGet).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(4000 - POLL_INTERVAL_MS)

      const result = await promise
      expect(result.upload_status).toBe('complete')
      expect(mockGet).toHaveBeenCalledTimes(2)
    })

    it('keeps Retry-After within the processing deadline', async () => {
      mockGet.mockRejectedValueOnce(new ApiError('rate limited', 429, { retry_after: 4 }))
      const result = pollImageUntilUploaded('img-1', { timeoutMs: 1000 })
      result.catch(() => {})
      await vi.advanceTimersByTimeAsync(1000)
      await expect(result).rejects.toBeInstanceOf(ImageProcessingTimeoutError)
      expect(mockGet).toHaveBeenCalledTimes(1)
    })

    it('recovers after retryable upload-state errors without Retry-After', async () => {
      mockGet
        .mockRejectedValueOnce(new ApiError('server error', 500))
        .mockRejectedValueOnce(new ApiError('server error', 500))
        .mockResolvedValueOnce({
          upload_state: makeState({ upload_status: 'complete', ready: true }),
        })

      const promise = pollImageUntilUploaded('img-1', { timeoutMs: 10_000 })
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)

      const result = await promise
      expect(result.upload_status).toBe('complete')
      expect(mockGet).toHaveBeenCalledTimes(3)
    })

    it('rejects after too many retryable upload-state errors', async () => {
      mockGet
        .mockRejectedValueOnce(new ApiError('server error', 500))
        .mockRejectedValueOnce(new ApiError('server error', 500))
        .mockRejectedValueOnce(new ApiError('server error', 500))

      const promise = pollImageUntilUploaded('img-1', { timeoutMs: 10_000 })
      promise.catch(() => {})
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)

      await expect(promise).rejects.toMatchObject({ name: 'ApiError', status: 500 })
      expect(mockGet).toHaveBeenCalledTimes(3)
    })

    it('aborts an in-flight upload-state request when the caller aborts', async () => {
      const controller = new AbortController()
      mockGet.mockImplementationOnce((_path: string, options?: { signal?: AbortSignal }) => {
        return new Promise((_resolve, reject) => {
          options?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          )
        })
      })

      const promise = pollImageUntilUploaded('img-1', {
        signal: controller.signal,
        timeoutMs: 10_000,
      })
      promise.catch(() => {})
      await flushMicrotasks()
      controller.abort()

      await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
    })

    it('aborts while waiting on the upload stream', async () => {
      const controller = new AbortController()
      mockGet.mockResolvedValueOnce({ upload_state: makeState() })

      const promise = pollImageUntilUploaded('img-1', {
        signal: controller.signal,
        timeoutMs: 10_000,
      })
      promise.catch(() => {})
      await flushMicrotasks()
      controller.abort()

      await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
    })

    it('cancels a recovery retry when a newer event completes the upload', async () => {
      mockGet
        .mockResolvedValueOnce({ upload_state: makeState() })
        .mockRejectedValueOnce(new ApiError('busy', 503))
      const wait = pollImageUntilUploaded('img-1')
      await vi.advanceTimersByTimeAsync(0)
      opened.mock.calls[0]![0].emitConnectionError()
      await vi.advanceTimersByTimeAsync(0)
      opened.mock.calls[0]![0].emit('state', makeState({ upload_status: 'complete', ready: true }))
      await wait
      expect(opened.mock.calls[0]![0].closed).toBe(true)
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
      expect(mockGet).toHaveBeenCalledTimes(2)
    })

    it('recovers a dropped completion event with one final read at the deadline', async () => {
      mockGet.mockResolvedValueOnce({ upload_state: makeState() }).mockResolvedValueOnce({
        upload_state: makeState({ upload_status: 'complete', ready: true }),
      })
      const wait = pollImageUntilUploaded('img-1', { timeoutMs: 1000 })
      wait.catch(() => {})
      await vi.advanceTimersByTimeAsync(999)
      expect(mockGet).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      await expect(wait).resolves.toMatchObject({ upload_status: 'complete' })
      expect(mockGet).toHaveBeenCalledTimes(2)
      expect(opened.mock.calls[0]![0].closed).toBe(true)
    })

    it('still times out when the final read shows processing', async () => {
      mockGet
        .mockResolvedValueOnce({ upload_state: makeState() })
        .mockResolvedValueOnce({ upload_state: makeState() })
      const wait = pollImageUntilUploaded('img-1', { timeoutMs: 1000 })
      wait.catch(() => {})
      await vi.advanceTimersByTimeAsync(1000)
      await expect(wait).rejects.toBeInstanceOf(ImageProcessingTimeoutError)
      expect(mockGet).toHaveBeenCalledTimes(2)
    })

    it.each(['initial', 'final'])(
      'times out when the %s upload-state request stalls',
      async phase => {
        if (phase === 'final') mockGet.mockResolvedValueOnce({ upload_state: makeState() })
        mockGet.mockImplementationOnce((_path: string, options?: { signal?: AbortSignal }) => {
          return new Promise((_resolve, reject) => {
            options?.signal?.addEventListener(
              'abort',
              () => reject(new DOMException('Aborted', 'AbortError')),
              { once: true },
            )
          })
        })

        const promise = pollImageUntilUploaded('img-1', { timeoutMs: 1000 })
        promise.catch(() => {})
        await vi.advanceTimersByTimeAsync(phase === 'final' ? 6000 : 1000)
        await expect(promise).rejects.toBeInstanceOf(ImageProcessingTimeoutError)
      },
    )

    it('rejects and closes the stream when moderation blocks a processing image', async () => {
      mockGet.mockResolvedValueOnce({ upload_state: makeState() })
      const wait = pollImageUntilUploaded('img-1')
      wait.catch(() => {})
      await vi.advanceTimersByTimeAsync(0)
      const source = opened.mock.calls[0]![0]
      source.emit('state', makeState({ blocked: true, upload_status: 'complete' }))
      await expect(wait).rejects.toBeInstanceOf(ImageBlockedError)
      expect(source.closed).toBe(true)
    })

    it('throws ImageBlockedError when moderation has already blocked the image', async () => {
      mockGet.mockResolvedValueOnce({
        upload_state: makeState({ id: 'img-2', blocked: true, upload_status: 'complete' }),
      })
      await expect(pollImageUntilUploaded('img-2', { timeoutMs: 5000 })).rejects.toBeInstanceOf(
        ImageBlockedError,
      )
    })
  })
})
