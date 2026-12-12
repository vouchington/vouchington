import type { TransactionQuery } from '@data-stores/psql'

type DisputeNoticeCoverage = {
  change_id: string
  notice_ids: string[]
  overflow: boolean
  used_full_budget: boolean
}

// Both snapshots use the same page-wide budgets. Raw index probes stop before deduplication.
const copyrightCoverage = `WITH RECURSIVE eligible AS MATERIALIZED (
       SELECT row_number() OVER (ORDER BY change.id) AS position, change.id, dispute.post_id,
         dispute.disputant_user_id, dispute.post_author_user_id
       FROM review_dispute_lifecycle_changes change
       JOIN review_disputes dispute ON dispute.id = change.review_dispute_id
       WHERE change.id = ANY($1::uuid[]) AND change.id < $2::uuid
         AND dispute.resolved_at IS NOT NULL
         AND GREATEST(dispute.resolved_at, dispute.sent_at) < $3::timestamptz - INTERVAL '6 months'
     ), coverage AS (
       SELECT 0::bigint AS position, NULL::uuid AS change_id,
         NULL::uuid AS disputant_user_id, NULL::uuid AS post_author_user_id,
         ARRAY[]::uuid[] AS notice_ids, ARRAY[]::uuid[] AS target_ids,
         $4::integer AS remaining_placements, $4::integer AS remaining_targets,
         false AS overflow, false AS used_full_budget
       UNION ALL
       SELECT eligible.position, eligible.id, eligible.disputant_user_id, eligible.post_author_user_id,
         targets.notice_ids, targets.ids,
         coverage.remaining_placements - cardinality(placements.ids),
         coverage.remaining_targets - cardinality(targets.ids),
         cardinality(placements.ids) > coverage.remaining_placements
           OR cardinality(targets.ids) > coverage.remaining_targets,
         CASE WHEN cardinality(placements.ids) > coverage.remaining_placements
           THEN coverage.remaining_placements = $4 ELSE coverage.remaining_targets = $4 END
       FROM coverage
       JOIN eligible ON eligible.position = coverage.position + 1
       CROSS JOIN LATERAL (
         SELECT ARRAY(
           SELECT placement_id FROM (
             SELECT placement_id FROM image_placements
             WHERE post_id = eligible.post_id ORDER BY image_id LIMIT ($4 + 1)
           ) placement_page LIMIT (coverage.remaining_placements + 1)
         ) AS ids
         LIMIT 1
       ) placements
       CROSS JOIN LATERAL (
         SELECT COALESCE(array_agg(bound.id), ARRAY[]::uuid[]) AS ids,
           COALESCE(array_agg(bound.copyright_notice_id), ARRAY[]::uuid[]) AS notice_ids
         FROM (
           SELECT limited.id, limited.copyright_notice_id
           FROM (
             SELECT target.id, target.copyright_notice_id
             FROM unnest(placements.ids) AS placement(id)
             CROSS JOIN LATERAL (
               SELECT id, copyright_notice_id FROM copyright_notice_targets
               WHERE placement_id = placement.id
               ORDER BY placement_revision LIMIT ($4 + 1)
             ) target
             WHERE cardinality(placements.ids) <= coverage.remaining_placements
             LIMIT ($4 + 1)
           ) limited
           LIMIT (coverage.remaining_targets + 1)
         ) bound
         LIMIT 1
       ) targets
       WHERE NOT coverage.overflow
     )`

export async function listReviewDisputeCopyrightNotices(
  query: TransactionQuery,
  ids: string[],
  cutoffId: string,
  now: Date,
  budget: number,
): Promise<DisputeNoticeCoverage[]> {
  const { rows } = await query<DisputeNoticeCoverage>(
    `/* listReviewDisputeCopyrightNotices */ ${copyrightCoverage}
     SELECT change_id, notice_ids, overflow, used_full_budget
     FROM coverage WHERE position > 0 ORDER BY position`,
    [ids, cutoffId, now, budget],
  )
  return rows
}

type CoveredDisputeDeleteResult = {
  changed: number
  overflow_change_id: string | null
  overflow_used_full_budget: boolean | null
}

export async function deleteCoveredReviewDisputeChanges(
  query: TransactionQuery,
  ids: string[],
  cutoffId: string,
  now: Date,
  budget: number,
  lockedNoticeIds: string[],
): Promise<CoveredDisputeDeleteResult> {
  const { rows } = await query<CoveredDisputeDeleteResult>(
    `/* deleteExpiredReviewDisputeChanges */ ${copyrightCoverage},
     covered AS MATERIALIZED (
       SELECT position, row_number() OVER (ORDER BY position) AS probe_position,
         change_id, disputant_user_id, post_author_user_id, notice_ids, target_ids
       FROM coverage WHERE position > 0 AND NOT overflow AND notice_ids <@ $5::uuid[]
     ), assessment_coverage AS (
       SELECT 0::bigint AS probe_position, 0::bigint AS position, NULL::uuid AS change_id,
         ARRAY[]::uuid[] AS assessment_ids, $4::integer AS remaining,
         false AS overflow, false AS used_full_budget
       UNION ALL
       SELECT covered.probe_position, covered.position, covered.change_id, assessments.ids,
         prior.remaining - cardinality(assessments.ids),
         cardinality(assessments.ids) > prior.remaining, prior.remaining = $4
       FROM assessment_coverage prior
       JOIN covered ON covered.probe_position = prior.probe_position + 1
       CROSS JOIN LATERAL (
         SELECT ARRAY(
           SELECT page.copyright_notice_legal_hold_assessment_id FROM (
             SELECT link.copyright_notice_legal_hold_assessment_id
             FROM unnest(covered.target_ids) target(id)
             CROSS JOIN LATERAL (
               SELECT copyright_notice_legal_hold_assessment_id
               FROM copyright_notice_legal_hold_assessment_targets
               WHERE copyright_notice_target_id = target.id
               ORDER BY copyright_notice_legal_hold_assessment_id LIMIT ($4 + 1)
             ) link
             LIMIT ($4 + 1)
           ) page LIMIT (prior.remaining + 1)
         ) AS ids LIMIT 1
       ) assessments
       WHERE NOT prior.overflow
     ), boundary AS MATERIALIZED (
       SELECT change_id, used_full_budget FROM (
         SELECT position, change_id, used_full_budget FROM coverage WHERE overflow
         UNION ALL
         SELECT position, change_id, used_full_budget FROM assessment_coverage WHERE overflow
       ) overflow ORDER BY position LIMIT 1
     ), deleted AS (
       DELETE FROM review_dispute_lifecycle_changes AS change
       USING covered, assessment_coverage assessments
       WHERE change.id = assessments.change_id AND assessments.change_id = covered.change_id
         AND NOT assessments.overflow AND change.id = ANY($1::uuid[])
         AND NOT EXISTS (
           SELECT 1 FROM user_legal_preservation_holds hold
           WHERE hold.account_user_id IN (
             change.changed_by_id, covered.disputant_user_id, covered.post_author_user_id
           ) AND hold.released_at IS NULL
         )
         AND NOT EXISTS (
           SELECT 1 FROM unnest(assessments.assessment_ids) assessment(id)
           CROSS JOIN LATERAL (
             SELECT id FROM copyright_notice_legal_hold_assessments hold
             WHERE hold.id = assessment.id
               AND hold.is_from_original_claimant AND hold.is_same_material
               AND hold.proceeding_kind IS NOT NULL AND hold.commenced_at IS NOT NULL
               AND hold.received_by_designated_agent_at IS NOT NULL
             LIMIT 1
           ) hold
           WHERE (
             SELECT resolved.id FROM copyright_notice_legal_hold_resolutions resolved
             WHERE resolved.copyright_notice_legal_hold_assessment_id = hold.id LIMIT 1
           ) IS NULL
         )
         AND NOT EXISTS (
           SELECT 1 FROM unnest(covered.notice_ids) AS notice(id)
           CROSS JOIN LATERAL (
             SELECT 1 FROM copyright_case_preservation_holds hold
             WHERE hold.copyright_notice_id = notice.id AND hold.released_at IS NULL LIMIT 1
           ) active_hold
         )
       RETURNING change.id
     )
     SELECT (SELECT count(*)::int FROM deleted) AS changed,
       (SELECT change_id FROM boundary) AS overflow_change_id,
       (SELECT used_full_budget FROM boundary) AS overflow_used_full_budget`,
    [ids, cutoffId, now, budget, lockedNoticeIds],
  )
  return rows[0]!
}
