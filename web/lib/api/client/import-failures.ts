'use client'

import { ApiError, getRetryAfterMs } from '@vouchington/api-client'
import type { MessageKey } from '@ts-shared/ui-messages'
import type { ImportResult, RssFeedImportErrorCode, RssFeedImportStatus } from './import-export'
import { clientApi } from './instance'
import { waitForStatusRetry } from './progress-reads'

const RETRY_DELAY_MS = 1000

export const IMPORT_FAILURE_REASONS = {
  INVALID_URL: 'shared.importResult.invalidUrl',
  INVALID_FEED_CONTENT: 'shared.importResult.noFeed',
  FEED_FETCH_TIMEOUT: 'shared.importResult.timeout',
  CONTRIBUTION_LIMIT_EXCEEDED:
    'extracted.posts.contributionGatedCta.youHaveReachedTheCurrentContribution_b3fa428c',
  ACCOUNT_SUSPENDED: 'extracted.accountStatus.page.yourAccountHasBeenSuspended_b51655b9',
  RELATION_LIMIT_REACHED: 'shared.relationLimit.follow',
  IMPORT_FAILED: 'shared.importResult.unknown',
} as const satisfies Record<RssFeedImportErrorCode, MessageKey>

/** Reads a finished import page by page and hands over the failed rows of each page. */
export async function loadImportFailures(
  importId: string,
  signal: AbortSignal,
  onPage: (failures: ImportResult[]) => void,
  { after, remaining }: { after?: string; remaining?: number } = {},
): Promise<void> {
  const status = await readPage(importId, signal, after)
  signal.throwIfAborted()
  const failures = status.rows.filter(row => row.status === 'error')
  if (failures.length > 0) onPage(failures)
  const left = (remaining ?? status.import.failed_rows) - failures.length
  const { has_next_page: hasNextPage, end_cursor: next } = status.page_info
  if (left <= 0 || !hasNextPage || !next) return
  await loadImportFailures(importId, signal, onPage, { after: next, remaining: left })
}

async function readPage(
  importId: string,
  signal: AbortSignal,
  after: string | undefined,
  attemptsLeft = 2,
): Promise<RssFeedImportStatus> {
  try {
    return await clientApi.get<RssFeedImportStatus>(
      `/api/v1/my/import/rss-feeds/${encodeURIComponent(importId)}`,
      { searchParams: after ? { after } : undefined, signal },
    )
  } catch (err) {
    signal.throwIfAborted()
    const passing =
      err instanceof TypeError ||
      (err instanceof ApiError && (err.status === 429 || err.status >= 500))
    if (!passing || attemptsLeft === 0) throw err
    const retryAfter = err instanceof ApiError ? getRetryAfterMs(err) : null
    await waitForStatusRetry(retryAfter ?? RETRY_DELAY_MS, signal)
    return readPage(importId, signal, after, attemptsLeft - 1)
  }
}
