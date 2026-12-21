'use client'

import { ApiError, parseErrorResponseBody } from '@vouchington/api-client'
import { authRecoveryFetch } from './auth-recovery-fetch'
import { watchProgress } from './watch-progress'
import type { RssFeedImportStatus } from './import-export'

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
  async function readStatus(requestSignal?: AbortSignal) {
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

  let completed: RssFeedImportStatus | undefined
  if (signal?.aborted) return
  await watchProgress<ImportProgress>({
    url: `/api/v1/imports/${encodeURIComponent(importId)}/stream`,
    eventName: 'progress',
    signal,
    async read(requestSignal) {
      try {
        const body = await readStatus(requestSignal)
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
        // A just-created import may not yet be visible on the replica.
        if (
          err instanceof ApiError &&
          (err.status === 404 || err.status === 429 || err.status >= 500)
        )
          return
        if (err instanceof TypeError) return
        throw err
      }
    },
    accept(progress) {
      onProgress(progress)
      return progress.done
    },
  })
  // Only source creation needs the row IDs and errors omitted from progress frames.
  if (onCompleted) {
    signal?.throwIfAborted()
    const status = completed ?? (await readStatus(signal))
    signal?.throwIfAborted()
    onCompleted(status)
  }
}
