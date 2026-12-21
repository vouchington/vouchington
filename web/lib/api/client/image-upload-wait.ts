'use client'

import { ApiError, getRetryAfterMs } from '@vouchington/api-client'
import { watchProgress } from './watch-progress'
import { getImageUploadState, type UploadStateResponse } from './image-upload-api'
import { ImageBlockedError, ImageProcessingTimeoutError } from './image-upload-errors'
import { POLL_INTERVAL_MS, POLL_MAX_ERRORS, POLL_TIMEOUT_MS } from './image-upload-polling'

export async function pollImageUntilUploaded(
  imageId: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
) {
  throwIfAborted(options.signal)
  const timeout = createTimeoutSignal(options.signal, options.timeoutMs ?? POLL_TIMEOUT_MS)
  async function read(signal = timeout.signal, attempt = 1): Promise<UploadStateResponse> {
    signal.throwIfAborted()
    try {
      return await getImageUploadState(imageId, signal)
    } catch (err) {
      if (
        !(err instanceof ApiError) ||
        (err.status < 500 && err.status !== 429) ||
        attempt >= POLL_MAX_ERRORS
      )
        throw err
      await delay(getRetryAfterMs(err) ?? POLL_INTERVAL_MS, signal)
      return read(signal, attempt + 1)
    }
  }
  try {
    return await watchProgress<UploadStateResponse>({
      url: `/api/v1/images/${encodeURIComponent(imageId)}/state/stream`,
      eventName: 'state',
      signal: timeout.signal,
      read,
      accept(state) {
        if (state.blocked) throw new ImageBlockedError(imageId)
        if (state.upload_status === 'failed')
          throw new ApiError(state.upload_error ?? 'Image processing failed', 422)
        return state.upload_status === 'complete' || state.ready
      },
    })
  } catch (err) {
    throwIfAborted(options.signal)
    if (timeout.signal.aborted) throw new ImageProcessingTimeoutError(imageId)
    throw err
  } finally {
    timeout.cleanup()
  }
}

function createTimeoutSignal(signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController()
  // timer-allow: Bound upload reads, retries and streaming to 60 seconds by default.
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => {
    clearTimeout(timeout)
    controller.abort()
  }

  signal?.addEventListener('abort', onAbort, { once: true })

  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', onAbort)
    },
  }
}

function delay(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    // timer-allow: Retry failed reads at most twice within the upload deadline.
    const timeout = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timeout)
        reject(new DOMException('Aborted', 'AbortError'))
      },
      { once: true },
    )
  })
}

function throwIfAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
}
