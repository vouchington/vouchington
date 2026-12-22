'use client'

import type { MessageKey } from '@ts-shared/ui-messages'
import type { ImportResult, RssFeedImportErrorCode, RssFeedImportStatus } from './import-export'
import { clientApi } from './instance'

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

/** Reads the finished import's rows page by page until every failed one is found. */
export async function loadImportFailures(
  status: RssFeedImportStatus,
  signal: AbortSignal,
  found: ImportResult[] = [],
): Promise<ImportResult[]> {
  const failures = [...found, ...status.rows.filter(row => row.status === 'error')]
  if (failures.length >= status.import.failed_rows) return failures
  const { has_next_page: hasNextPage, end_cursor: after } = status.page_info
  if (!hasNextPage || !after) return failures
  const next = await clientApi.get<RssFeedImportStatus>(
    `/api/v1/my/import/rss-feeds/${encodeURIComponent(status.import.id)}`,
    { searchParams: { after }, signal },
  )
  return loadImportFailures(next, signal, failures)
}
