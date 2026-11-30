import { REVIEW_DISPUTE_HISTORY_RETENTION } from '../config-driven/utils/partition-drop-policies.mts'

/** The caller validates the monthly child identifier before constructing the probes. */
export function reviewDisputeHistoryHoldProbe(partition: string): string {
  return `EXISTS (
    SELECT 1
    FROM user_legal_preservation_holds hold
    JOIN LATERAL (
      SELECT dispute.id FROM review_disputes dispute
      WHERE dispute.disputant_user_id = hold.account_user_id
      UNION ALL
      SELECT dispute.id FROM review_disputes dispute
      WHERE dispute.post_author_user_id = hold.account_user_id
    ) AS party ON true
    JOIN ${partition} change ON change.review_dispute_id = party.id
    WHERE hold.released_at IS NULL LIMIT 1
  ) OR EXISTS (
    SELECT 1
    FROM copyright_notice_legal_hold_assessments hold
    JOIN copyright_notice_legal_hold_assessment_targets held_target
      ON held_target.copyright_notice_legal_hold_assessment_id = hold.id
    JOIN copyright_notice_targets target ON target.id = held_target.copyright_notice_target_id
    JOIN image_placements placement ON placement.placement_id = target.placement_id
    JOIN review_disputes dispute ON dispute.post_id = placement.post_id
    JOIN ${partition} change ON change.review_dispute_id = dispute.id
    WHERE hold.is_from_original_claimant AND hold.is_same_material
      AND hold.proceeding_kind IS NOT NULL AND hold.commenced_at IS NOT NULL
      AND hold.received_by_designated_agent_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_legal_hold_resolutions resolved
        WHERE resolved.copyright_notice_legal_hold_assessment_id = hold.id
      )
    LIMIT 1
  ) OR EXISTS (
    SELECT 1
    FROM copyright_case_preservation_holds hold
    JOIN copyright_notice_targets target ON target.copyright_notice_id = hold.copyright_notice_id
    JOIN image_placements placement ON placement.placement_id = target.placement_id
    JOIN review_disputes dispute ON dispute.post_id = placement.post_id
    JOIN ${partition} change ON change.review_dispute_id = dispute.id
    WHERE hold.released_at IS NULL LIMIT 1
  )`
}

/** Age the complaint-access window from its disposition as well as the audit event. */
export function reviewDisputeHistoryPendingProbe(partition: string, referenceDate: Date): string {
  const { minimum } = REVIEW_DISPUTE_HISTORY_RETENTION
  return `EXISTS (
    SELECT 1
    FROM review_disputes dispute
    JOIN ${partition} change ON change.review_dispute_id = dispute.id
    WHERE dispute.resolved_at IS NULL
      OR GREATEST(dispute.resolved_at, dispute.sent_at) >=
        '${referenceDate.toISOString()}'::timestamptz - make_interval(months => ${minimum})
    LIMIT 1
  )`
}
