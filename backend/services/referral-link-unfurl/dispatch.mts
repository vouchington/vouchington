import { executeHandlerWithKeysetPages } from '@vouchington/postgres'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { enqueueBulkUnfurlReferralLinks } from '@queues/unfurl-referral-links/enqueues'

import { resolveReferralUnfurlPageLimits, type ReferralUnfurlPageLimits } from './work-limits.mts'
import type { UnfurlDispatchCursor } from '@queues/unfurl-referral-links/types'

/**
 * Self-heals parents stuck requested-but-not-completed (e.g. a crashed/lost job) by
 * re-enqueueing them, backed by idx_user_referral_program_links__unfurl_requested.
 * Deliberately excludes already-failed parents: a failure is a real, owner-surfaced
 * terminal outcome (not a stuck job), and a fresh unfurl request clears
 * unfurl_failed_at before re-enqueueing (see requestReferralLinkUnfurl) -- so this
 * dispatcher only needs to catch in-flight loss, not retry permanent failures forever.
 */
export async function dispatchUnfurlReferralLinks(
  cursor?: UnfurlDispatchCursor,
  saveProgress?: (cursor: UnfurlDispatchCursor) => Promise<void>,
  options: { referralLinkIds?: readonly string[]; limits?: ReferralUnfurlPageLimits } = {},
) {
  const limits = resolveReferralUnfurlPageLimits(options.limits)
  const sweepStartedAt = cursor?.sweepStartedAt ?? new Date().toISOString()
  await saveProgress?.({ sweepStartedAt, ...(cursor?.after && { after: cursor.after }) })
  type UnfurlRow = { id: string; requested_at: string }
  const cursorFor = (row: UnfurlRow) => ({ requestedAt: row.requested_at, id: row.id })
  const readPage = async (lastRow: UnfurlRow | undefined, limit: number) => {
    const queryStatement = sql`/* dispatchUnfurlReferralLinks */
      SELECT id, unfurl_requested_at::text AS requested_at
      FROM user_referral_program_links
      WHERE unfurl_requested_at <= ${sweepStartedAt}::timestamptz
        AND unfurl_completed_at IS NULL
        AND unfurl_failed_at IS NULL
        AND deleted_at IS NULL
    `

    if (options.referralLinkIds !== undefined)
      queryStatement.append(sql` AND id = ANY(${[...options.referralLinkIds]}::uuid[])`)

    const after = lastRow ? cursorFor(lastRow) : cursor?.after
    if (after)
      queryStatement.append(
        sql` AND (unfurl_requested_at, id) > (${after.requestedAt}::timestamptz, ${after.id}::uuid)`,
      )
    queryStatement.append(sql` ORDER BY unfurl_requested_at, id LIMIT ${limit}`)
    return (await read<UnfurlRow>(queryStatement)).rows
  }

  let total = 0
  const result = await executeHandlerWithKeysetPages<UnfurlRow>({
    batchSize: limits.batchSize,
    maxRows: limits.maxRows,
    readPage,
    handler: async rows => {
      total += rows.length
      // One batched add, then one cursor save: progress advances past a batch only after the
      // whole batch was accepted. A failed batch is re-read and re-added on the next run, and
      // each parent's debounce dedup id collapses that replay. The page walk never calls the
      // handler with an empty batch.
      await enqueueBulkUnfurlReferralLinks(rows.map(row => ({ parentLinkId: row.id })))
      await saveProgress?.({ sweepStartedAt, after: cursorFor(rows.at(-1)!) })
    },
  })
  return { count: total, hasMore: result.hasMore }
}
