'use client'

import { ApiError, getRetryAfterMs, parseErrorResponseBody } from '@vouchington/api-client'
import { authRecoveryFetch } from './auth-recovery-fetch'
import { readFinalStatus, waitForStatusRetry } from './progress-reads'
import { watchProgress } from './watch-progress'
import type { RssFeedImportStatus } from './import-export'

const IMPORT_MAX_TRANSIENT_ERRORS = 3
const IMPORT_RETRY_DELAY_MS = 1000
const IMPORT_IDLE_TIMEOUT_MS = 60_000

export interface ImportProgress {
  batchId: string
  completed: number
  failed: number
  skipped: number
  total: number
  done: boolean
}

export async function streamImportProgress(
  importId: string,
  onProgress: (progress: ImportProgress) => void,
  signal?: AbortSignal,
  onCompleted?: (status: RssFeedImportStatus) => void,
): Promise<void> {
  async function readStatus(requestSignal: AbortSignal) {
    const response = await authRecoveryFetch(
      `/api/v1/my/import/rss-feeds/${encodeURIComponent(importId)}`,
      {
        credentials: 'include',
        signal: requestSignal,
        headers: { Accept: 'application/json' },
      },
    )

    if (!response.ok) {
      throw new ApiError(
        'Import status failed',
        response.status,
        await parseErrorResponseBody(response),
      )
    }

    return (await response.json()) as RssFeedImportStatus
  }

  const timeoutError = new Error('Import progress timed out')
  let transientErrors = 0
  function recordFailure(err: unknown, requestSignal: AbortSignal) {
    requestSignal.throwIfAborted()
    // A just-created import may not yet be visible on the replica.
    const transient =
      err instanceof TypeError ||
      (err instanceof ApiError && (err.status === 404 || err.status === 429 || err.status >= 500))
    if (!transient) throw err
    transientErrors += 1
    if (transientErrors >= IMPORT_MAX_TRANSIENT_ERRORS) throw err
  }

  async function readRows(requestSignal: AbortSignal): Promise<RssFeedImportStatus> {
    try {
      return await readStatus(requestSignal)
    } catch (err) {
      recordFailure(err, requestSignal)
      const retryAfter = err instanceof ApiError ? getRetryAfterMs(err) : null
      await waitForStatusRetry(retryAfter ?? IMPORT_RETRY_DELAY_MS, requestSignal)
      return readRows(requestSignal)
    }
  }

  let completed: RssFeedImportStatus | undefined
  if (signal?.aborted) return
  await watchProgress<ImportProgress>({
    url: `/api/v1/imports/${encodeURIComponent(importId)}/stream`,
    eventName: 'progress',
    timeoutMs: IMPORT_IDLE_TIMEOUT_MS,
    timeoutError,
    resetOnEvent: true,
    signal,
    async read(requestSignal) {
      try {
        const body = await readStatus(requestSignal)
        requestSignal.throwIfAborted()
        const summary = body.import
        const done = summary.pending_rows === 0 || summary.completed_at !== null
        if (done) completed = body
        return {
          batchId: summary.id,
          completed: summary.completed_rows,
          failed: summary.failed_rows - summary.skipped_rows,
          skipped: summary.skipped_rows,
          total: summary.total_rows,
          done,
        }
      } catch (err) {
        recordFailure(err, requestSignal)
        return undefined
      }
    },
    accept(progress) {
      transientErrors = 0
      onProgress(progress)
      return progress.done
    },
  })
  // Only source creation needs the row IDs and errors omitted from progress frames.
  if (onCompleted) {
    signal?.throwIfAborted()
    const status = completed ?? (await readFinalStatus(readRows, signal, timeoutError))
    signal?.throwIfAborted()
    onCompleted(status)
  }
}
