'use client'

import { ApiError, getRetryAfterMs } from '@vouchington/api-client'
import { getImageUploadState } from './image-upload-api'
import { ImageBlockedError, ImageProcessingTimeoutError } from './image-upload-errors'
import { POLL_INTERVAL_MS, POLL_MAX_ERRORS, POLL_TIMEOUT_MS } from './image-upload-polling'

export async function pollImageUntilUploaded(
  imageId: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
) {
  let timeoutAt = Date.now() + (options.timeoutMs ?? POLL_TIMEOUT_MS)
  let errors = 0

  async function poll(): Promise<Awaited<ReturnType<typeof getImageUploadState>>> {
    const remainingMs = getRemainingMs(timeoutAt, imageId)
    throwIfAborted(options.signal)

    try {
      const request = createTimeoutSignal(options.signal, remainingMs)
      const state = await getImageUploadState(imageId, request.signal).finally(request.cleanup)
      errors = 0
      if (state.blocked) throw new ImageBlockedError(imageId)
      if (state.upload_status === 'failed') {
        throw new ApiError(state.upload_error ?? 'Image processing failed', 422)
      }
      if (state.upload_status === 'complete' || state.ready) return state
    } catch (err) {
      if (isAbortError(err)) {
        throwIfAborted(options.signal)
        throw new ImageProcessingTimeoutError(imageId)
      }
      if (!(err instanceof ApiError) || (err.status < 500 && err.status !== 429)) throw err
      const retryAfterMs = getRetryAfterMs(err)
      if (retryAfterMs !== null) {
        timeoutAt += retryAfterMs
        await delay(retryAfterMs, options.signal)
        return poll()
      }
      errors += 1
      if (errors >= POLL_MAX_ERRORS) throw err
    }

    await delay(Math.min(POLL_INTERVAL_MS, getRemainingMs(timeoutAt, imageId)), options.signal)
    return poll()
  }

  return poll()
}

function getRemainingMs(timeoutAt: number, imageId: string): number {
  const remainingMs = timeoutAt - Date.now()
  if (remainingMs <= 0) throw new ImageProcessingTimeoutError(imageId)
  return remainingMs
}

function createTimeoutSignal(signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController()
  // timer-allow: Abort a stalled upload status request.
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

/* c8 ignore next 2 -- V8 can mark the private helper signature uncovered; polling tests cover the body. */
function delay(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    // timer-allow: Pace upload status checks until the processing deadline.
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

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}
