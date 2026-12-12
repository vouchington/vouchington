import type { TransactionQuery } from '@data-stores/psql'
import { lockRetentionPreservationAccounts } from '@data-stores/psql/retention-preservation-lock'
import sql from 'sql-template-strings'
import { getMinUuidv7ForDate } from '@modules/utils'
import {
  deleteCoveredReviewDisputeChanges,
  listReviewDisputeCopyrightNotices,
} from './cleanup-review-dispute-notices.mts'

async function deleteExpiredMembershipChanges(
  query: TransactionQuery,
  ids: string[],
  cutoff: Date,
): Promise<number> {
  await lockRetentionPreservationAccounts(
    query,
    sql`SELECT change.user_id FROM membership_changes AS change WHERE change.id = ANY(${ids}::uuid[])`,
  )
  const result = await query(
    `/* deleteExpiredMembershipChanges */
     DELETE FROM membership_changes AS change
     WHERE change.id = ANY($1::uuid[])
       AND change.id < $2::uuid
       AND NOT EXISTS (
         SELECT 1 FROM user_legal_preservation_holds hold
         WHERE hold.account_user_id = change.user_id AND hold.released_at IS NULL
       )
       AND NOT EXISTS (
         SELECT 1 FROM stripe_events event
         JOIN stripe_event_processing_work_items work ON work.stripe_event_id = event.id
         WHERE event.stripe_event_id = change.stripe_event_id
       )`,
    [ids, getMinUuidv7ForDate(cutoff)],
  )
  return result.rowCount ?? 0
}

async function lockReviewDisputePreservation(
  query: TransactionQuery,
  ids: string[],
  noticeIds: string[],
): Promise<string[]> {
  const { rows } = await query<{ id: string }>(
    `/* lockReviewDisputeCopyrightNotices */
     SELECT notice.id FROM copyright_notices notice
     WHERE notice.id = ANY($1::uuid[])
     ORDER BY notice.id
     -- lock-reason: prevents: deleting history during case hold placement; writer: lockCopyrightNoticeForLegalWrite (FOR NO KEY UPDATE).
     FOR SHARE OF notice`,
    [noticeIds],
  )
  await lockRetentionPreservationAccounts(
    query,
    sql`SELECT account.id
      FROM review_dispute_lifecycle_changes AS change
      JOIN review_disputes AS dispute ON dispute.id = change.review_dispute_id
      CROSS JOIN LATERAL unnest(ARRAY[
        change.changed_by_id, dispute.disputant_user_id, dispute.post_author_user_id
      ]) AS account(id)
      WHERE change.id = ANY(${ids}::uuid[])`,
  )
  return rows.map(notice => notice.id)
}

async function prepareReviewDisputePreservation(
  query: TransactionQuery,
  ids: string[],
  cutoffId: string,
  now: Date,
  budget: number,
) {
  const rows = await listReviewDisputeCopyrightNotices(query, ids, cutoffId, now, budget)
  const last = rows.at(-1)
  let evaluatedIds = ids
  let deletableIds = ids
  if (last?.overflow) {
    const boundary = ids.indexOf(last.change_id)
    deletableIds = ids.slice(0, boundary)
    // With the full allowance for whichever limit it hit, this row is oversized. Leave it for a later pass.
    evaluatedIds = last.used_full_budget ? ids.slice(0, boundary + 1) : deletableIds
  }
  const noticeIds = [...new Set(rows.flatMap(row => (row.overflow ? [] : row.notice_ids)))]
  const lockedNoticeIds = await lockReviewDisputePreservation(query, deletableIds, noticeIds)
  return { evaluatedIds, deletableIds, lockedNoticeIds }
}

async function deleteExpiredReviewDisputeChanges(
  query: TransactionQuery,
  ids: string[],
  cutoff: Date,
  now: Date,
  budget: number,
): Promise<{ changed: number; scanned: number; deferred: number }> {
  const cutoffId = getMinUuidv7ForDate(cutoff)
  const { evaluatedIds, deletableIds, lockedNoticeIds } = await prepareReviewDisputePreservation(
    query,
    ids,
    cutoffId,
    now,
    budget,
  )
  // Rebuild coverage and check holds in a fresh snapshot after acquiring the fences.
  const result = await deleteCoveredReviewDisputeChanges(
    query,
    deletableIds,
    cutoffId,
    now,
    budget,
    lockedNoticeIds,
  )
  const boundary = result.overflow_change_id
  if (boundary === null)
    return {
      changed: result.changed,
      scanned: evaluatedIds.length,
      deferred: evaluatedIds.length - deletableIds.length,
    }
  const boundaryIndex = deletableIds.indexOf(boundary)
  if (boundaryIndex === -1) throw new Error('Dispute hold budget boundary is outside the page')
  return {
    changed: result.changed,
    // An earlier DELETE boundary supersedes any later discovery overflow.
    deferred: Number(result.overflow_used_full_budget),
    scanned: boundaryIndex + Number(result.overflow_used_full_budget),
  }
}

export async function deleteExpiredAuditHistory(
  query: TransactionQuery,
  kind: 'membership_changes' | 'review_dispute_lifecycle_changes',
  ids: string[],
  cutoff: Date,
  now: Date,
  budget: number,
): Promise<number | { changed: number; scanned: number; deferred: number }> {
  switch (kind) {
    case 'membership_changes':
      return deleteExpiredMembershipChanges(query, ids, cutoff)
    case 'review_dispute_lifecycle_changes':
      return deleteExpiredReviewDisputeChanges(query, ids, cutoff, now, budget)
  }
}
