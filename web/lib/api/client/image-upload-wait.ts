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
  async function read(signal: AbortSignal, attempt = 1): Promise<UploadStateResponse> {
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
  return watchProgress<UploadStateResponse>({
    url: `/api/v1/images/${encodeURIComponent(imageId)}/state/stream`,
    eventName: 'state',
    signal: options.signal,
    timeoutMs: options.timeoutMs ?? POLL_TIMEOUT_MS,
    timeoutError: new ImageProcessingTimeoutError(imageId),
    read,
    finalRead: signal => getImageUploadState(imageId, signal),
    accept(state) {
      if (state.blocked) throw new ImageBlockedError(imageId)
      if (state.upload_status === 'failed')
        throw new ApiError(state.upload_error ?? 'Image processing failed', 422)
      return state.upload_status === 'complete' || state.ready
    },
  })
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
