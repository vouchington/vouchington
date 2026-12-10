import type { TransactionQuery } from '@data-stores/psql'
import { lockRetentionPreservationAccounts } from '@data-stores/psql/retention-preservation-lock'
import sql from 'sql-template-strings'
import { getMinUuidv7ForDate } from '@modules/utils'

const COPYRIGHT_NOTICE_LOCK_PAGE_SIZE = 1000

export async function deleteExpiredMembershipChanges(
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
  cutoffId: string,
): Promise<string[]> {
  const { rows } = await query<{ id: string }>(
    `/* lockReviewDisputeCopyrightNotices */
     SELECT notice.id FROM copyright_notices notice
     WHERE notice.id IN (
       SELECT DISTINCT target.copyright_notice_id
       FROM review_dispute_lifecycle_changes change
       JOIN review_disputes dispute ON dispute.id = change.review_dispute_id
       JOIN image_placements placement ON placement.post_id = dispute.post_id
       JOIN copyright_notice_targets target ON target.placement_id = placement.placement_id
       WHERE change.id = ANY($1::uuid[]) AND change.id < $2::uuid
       ORDER BY target.copyright_notice_id
       LIMIT $3
     )
     ORDER BY notice.id
     LIMIT $3
     -- lock-reason: prevents: deleting history during case hold placement; writer: lockCopyrightNoticeForLegalWrite (FOR NO KEY UPDATE).
     FOR SHARE OF notice`,
    [ids, cutoffId, COPYRIGHT_NOTICE_LOCK_PAGE_SIZE],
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

export async function deleteExpiredReviewDisputeChanges(
  query: TransactionQuery,
  ids: string[],
  cutoff: Date,
  now: Date,
): Promise<number> {
  const cutoffId = getMinUuidv7ForDate(cutoff)
  // Recheck holds and defer any history linked to a notice outside the locked page.
  const lockedNoticeIds = await lockReviewDisputePreservation(query, ids, cutoffId)
  const result = await query(
    `/* deleteExpiredReviewDisputeChanges */
     DELETE FROM review_dispute_lifecycle_changes AS change
     USING review_disputes dispute
     WHERE change.id = ANY($1::uuid[])
       AND change.id < $2::uuid
       AND dispute.id = change.review_dispute_id
       AND dispute.resolved_at IS NOT NULL
       AND GREATEST(dispute.resolved_at, dispute.sent_at) < $3::timestamptz - INTERVAL '6 months'
       AND NOT EXISTS (
         SELECT 1 FROM user_legal_preservation_holds hold
         WHERE hold.account_user_id IN (
           change.changed_by_id, dispute.disputant_user_id, dispute.post_author_user_id
         ) AND hold.released_at IS NULL
       )
       AND NOT EXISTS (
         SELECT 1 FROM image_placements placement
         JOIN copyright_notice_targets target ON target.placement_id = placement.placement_id
         WHERE placement.post_id = dispute.post_id
           AND NOT (target.copyright_notice_id = ANY($4::uuid[]))
       )
       AND NOT EXISTS (
         SELECT 1 FROM image_placements placement
         JOIN copyright_notice_targets target ON target.placement_id = placement.placement_id
         JOIN copyright_notice_legal_hold_assessment_targets held_target
           ON held_target.copyright_notice_target_id = target.id
         JOIN copyright_notice_legal_hold_assessments hold
           ON hold.id = held_target.copyright_notice_legal_hold_assessment_id
         WHERE placement.post_id = dispute.post_id
           AND hold.is_from_original_claimant AND hold.is_same_material
           AND hold.proceeding_kind IS NOT NULL AND hold.commenced_at IS NOT NULL
           AND hold.received_by_designated_agent_at IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM copyright_notice_legal_hold_resolutions resolved
             WHERE resolved.copyright_notice_legal_hold_assessment_id = hold.id
           )
       )
       AND NOT EXISTS (
         SELECT 1 FROM image_placements placement
         JOIN copyright_notice_targets target ON target.placement_id = placement.placement_id
         JOIN copyright_case_preservation_holds hold ON hold.copyright_notice_id = target.copyright_notice_id
         WHERE placement.post_id = dispute.post_id AND hold.released_at IS NULL
       )`,
    [ids, cutoffId, now, lockedNoticeIds],
  )
  return result.rowCount ?? 0
}
