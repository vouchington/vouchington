import type { EntityReconciliationCandidate, EntityReconciliationWindow } from './types.mts'
import { readEntityReconciliationPage } from './candidates-query.mts'
import { readKeysetPages } from '@data-stores/psql'

import { getEntityReconciliationLimits, getEntityReconciliationLookback } from './work-limits.mts'
import type { CursorRunResult } from '@data-stores/psql/bounded-cursor-api'
export type { EntityReconciliationCandidate, EntityReconciliationWindow } from './types.mts'

export function getEntityReconciliationWindow(now = new Date()): EntityReconciliationWindow {
  const { lookback, margin } = getEntityReconciliationLookback()
  const end = new Date(now.getTime() - margin)
  return { start: new Date(end.getTime() - lookback), end }
}

export async function* streamEntityReconciliationCandidateBatches(
  window: EntityReconciliationWindow,
  options: {
    after?: EntityReconciliationCandidate
    limits?: ReturnType<typeof getEntityReconciliationLimits>
    onComplete?: (result: Pick<CursorRunResult<unknown>, 'rowsRead' | 'hasMore'>) => void
  } = {},
): AsyncGenerator<EntityReconciliationCandidate[]> {
  const limits = options.limits ?? getEntityReconciliationLimits()
  // Each page is its own query, so no connection is held while the consumer handles a batch.
  const pages = readKeysetPages<EntityReconciliationCandidate>({
    batchSize: limits.batchSize,
    maxRows: limits.maxRows,
    readPage: async (last, limit) =>
      (await readEntityReconciliationPage(window, last ?? options.after, limit)).map(toCandidate),
  })
  let rowsRead = 0
  let hasMore = true
  try {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- each page starts after the previous one
      const page = await pages.next()
      if (page.done) {
        hasMore = page.value.hasMore
        return
      }
      rowsRead += page.value.length
      yield page.value
    }
  } finally {
    options.onComplete?.({ rowsRead, hasMore })
  }
}

function toCandidate(
  row: Awaited<ReturnType<typeof readEntityReconciliationPage>>[number],
): EntityReconciliationCandidate {
  const changes = row.details?.changes as Record<string, { before?: unknown }> | undefined
  return {
    entityType: row.entity_type,
    entityId: row.entity_id,
    changedAtEpochUs: row.changed_at_epoch_us,
    ...(row.change_id ? { changeId: row.change_id } : {}),
    ...(row.entity_type === 'post_updated' ? { contentChanged: isPostContentChange(changes) } : {}),
    ...(row.entity_type === 'user' && typeof row.details?.referrerId === 'string'
      ? { referrerId: row.details.referrerId }
      : {}),
    ...(row.entity_type === 'user'
      ? { createdInWindow: row.details?.createdInWindow === true }
      : {}),
    ...(row.entity_type === 'community' &&
    typeof row.details?.xmin === 'string' &&
    typeof row.details.updatedAt === 'string'
      ? {
          communityInvalidation: {
            xmin: row.details.xmin,
            updatedAt: row.details.updatedAt,
            upperBoundMembershipId:
              typeof row.details.upperBoundMembershipId === 'string'
                ? row.details.upperBoundMembershipId
                : null,
          },
        }
      : {}),
  }
}

function isPostContentChange(changes?: Record<string, unknown>): boolean {
  if (!changes) return false
  return [
    'title',
    'markdown',
    'ai_summary_markdown',
    'structured_data',
    'post_images',
    'url_id',
  ].some(field => field in changes)
}
