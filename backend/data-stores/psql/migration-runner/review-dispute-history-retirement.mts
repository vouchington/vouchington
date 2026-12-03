import { REVIEW_DISPUTE_HISTORY_RETENTION } from '../config-driven/utils/partition-drop-policies.mts'

/**
 * Every active hold that protects a dispute's history, each as one `SELECT ... AS key` over
 * review dispute ids. Retirement refusal and held-row preservation both join these to a child, so
 * a row one protects can never be missed by the other.
 */
export const REVIEW_DISPUTE_HOLD_KEY_SOURCES: readonly string[] = [
  // A party to the dispute under an account hold.
  `SELECT dispute.id AS key
    FROM user_legal_preservation_holds hold
    JOIN review_disputes dispute ON dispute.disputant_user_id = hold.account_user_id
    WHERE hold.released_at IS NULL
    UNION ALL
    SELECT dispute.id AS key
    FROM user_legal_preservation_holds hold
    JOIN review_disputes dispute ON dispute.post_author_user_id = hold.account_user_id
    WHERE hold.released_at IS NULL`,
  // A copyright proceeding on the disputed post, assessed against an original claimant.
  `SELECT dispute.id AS key
    FROM copyright_notice_legal_hold_assessments hold
    JOIN copyright_notice_legal_hold_assessment_targets held_target
      ON held_target.copyright_notice_legal_hold_assessment_id = hold.id
    JOIN copyright_notice_targets target ON target.id = held_target.copyright_notice_target_id
    JOIN image_placements placement ON placement.placement_id = target.placement_id
    JOIN review_disputes dispute ON dispute.post_id = placement.post_id
    WHERE hold.is_from_original_claimant AND hold.is_same_material
      AND hold.proceeding_kind IS NOT NULL AND hold.commenced_at IS NOT NULL
      AND hold.received_by_designated_agent_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_legal_hold_resolutions resolved
        WHERE resolved.copyright_notice_legal_hold_assessment_id = hold.id
      )`,
  // An open copyright case preservation hold on the disputed post.
  `SELECT dispute.id AS key
    FROM copyright_case_preservation_holds hold
    JOIN copyright_notice_targets target ON target.copyright_notice_id = hold.copyright_notice_id
    JOIN image_placements placement ON placement.placement_id = target.placement_id
    JOIN review_disputes dispute ON dispute.post_id = placement.post_id
    WHERE hold.released_at IS NULL`,
]

/** The caller validates the monthly child identifier before constructing the probes. */
export function reviewDisputeHistoryHoldProbe(partition: string): string {
  return REVIEW_DISPUTE_HOLD_KEY_SOURCES.map(
    keys => `EXISTS (
    SELECT 1 FROM (${keys}) AS held
    JOIN ${partition} change ON change.review_dispute_id = held.key
    LIMIT 1
  )`,
  ).join(' OR ')
}

/** Disputes still open, or inside the complaint-access window after their disposition. */
export function reviewDisputePendingKeys(referenceDate: Date): string {
  const { minimum } = REVIEW_DISPUTE_HISTORY_RETENTION
  return `SELECT dispute.id AS key
    FROM review_disputes dispute
    WHERE dispute.resolved_at IS NULL
      OR GREATEST(dispute.resolved_at, dispute.sent_at) >=
        '${referenceDate.toISOString()}'::timestamptz - make_interval(months => ${minimum})`
}

/** Age the complaint-access window from its disposition as well as the audit event. */
export function reviewDisputeHistoryPendingProbe(partition: string, referenceDate: Date): string {
  return `EXISTS (
    SELECT 1 FROM (${reviewDisputePendingKeys(referenceDate)}) AS pending
    JOIN ${partition} change ON change.review_dispute_id = pending.key
    LIMIT 1
  )`
}
