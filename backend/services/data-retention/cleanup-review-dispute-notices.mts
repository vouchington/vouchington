import type { TransactionQuery } from '@data-stores/psql'

type DisputeNoticeCoverage = {
  change_id: string
  notice_ids: string[]
  overflow: boolean
  used_full_budget: boolean
}

// Both snapshots use the same page-wide budgets. Raw index probes stop before deduplication.
const copyrightCoverage = `WITH RECURSIVE eligible AS MATERIALIZED (
       SELECT row_number() OVER (ORDER BY change.id) AS position, change.id, dispute.post_id
       FROM review_dispute_lifecycle_changes change
       JOIN review_disputes dispute ON dispute.id = change.review_dispute_id
       WHERE change.id = ANY($1::uuid[]) AND change.id < $2::uuid
         AND dispute.resolved_at IS NOT NULL
         AND GREATEST(dispute.resolved_at, dispute.sent_at) < $3::timestamptz - INTERVAL '6 months'
     ), coverage AS (
       SELECT 0::bigint AS position, NULL::uuid AS change_id,
         ARRAY[]::uuid[] AS notice_ids, ARRAY[]::uuid[] AS target_ids,
         $4::integer AS remaining_placements, $4::integer AS remaining_targets,
         false AS overflow, false AS used_full_budget
       UNION ALL
       SELECT eligible.position, eligible.id, targets.notice_ids, targets.ids,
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

export async function deleteCoveredReviewDisputeChanges(
  query: TransactionQuery,
  ids: string[],
  cutoffId: string,
  now: Date,
  budget: number,
  lockedNoticeIds: string[],
): Promise<number> {
  // Split the assessment budget across covered targets. Each probe can read one extra link to
  // distinguish complete coverage from overflow without starving later targets in the page.
  const { rowCount } = await query(
    `/* deleteExpiredReviewDisputeChanges */ ${copyrightCoverage},
     covered AS MATERIALIZED (
       SELECT change_id, notice_ids, target_ids FROM coverage
       WHERE position > 0 AND NOT overflow AND notice_ids <@ $5::uuid[]
     ), target_scope AS MATERIALIZED (
       SELECT change_id, unnest(target_ids) AS target_id FROM covered
     ), assessment_budget AS (
       SELECT $4::integer / greatest(count(*)::integer, 1) AS per_target FROM target_scope
     ), protected_targets AS MATERIALIZED (
       SELECT scope.change_id FROM target_scope scope CROSS JOIN assessment_budget allowance
       CROSS JOIN LATERAL (
         WITH assessment_page AS MATERIALIZED (
           SELECT link.copyright_notice_legal_hold_assessment_id FROM (
             SELECT copyright_notice_legal_hold_assessment_id
             FROM copyright_notice_legal_hold_assessment_targets
             WHERE copyright_notice_target_id = scope.target_id
             ORDER BY copyright_notice_legal_hold_assessment_id LIMIT ($4 + 1)
           ) link LIMIT (allowance.per_target + 1)
         )
         SELECT (SELECT count(*) FROM assessment_page) > allowance.per_target OR EXISTS (
           SELECT 1 FROM (
             SELECT copyright_notice_legal_hold_assessment_id FROM assessment_page
             LIMIT allowance.per_target
           ) page
           CROSS JOIN LATERAL (
             SELECT id FROM copyright_notice_legal_hold_assessments hold
             WHERE hold.id = page.copyright_notice_legal_hold_assessment_id
               AND hold.is_from_original_claimant AND hold.is_same_material
               AND hold.proceeding_kind IS NOT NULL AND hold.commenced_at IS NOT NULL
               AND hold.received_by_designated_agent_at IS NOT NULL
             LIMIT 1
           ) hold
           WHERE (
             SELECT resolved.id FROM copyright_notice_legal_hold_resolutions resolved
             WHERE resolved.copyright_notice_legal_hold_assessment_id = hold.id LIMIT 1
           ) IS NULL
         ) AS keep_history
       ) assessment
       WHERE assessment.keep_history
     )
     DELETE FROM review_dispute_lifecycle_changes AS change
     USING review_disputes dispute, covered
     WHERE change.id = covered.change_id AND change.id = ANY($1::uuid[])
       AND dispute.id = change.review_dispute_id
       AND NOT EXISTS (
         SELECT 1 FROM user_legal_preservation_holds hold
         WHERE hold.account_user_id IN (
           change.changed_by_id, dispute.disputant_user_id, dispute.post_author_user_id
         ) AND hold.released_at IS NULL
       )
       AND NOT EXISTS (SELECT 1 FROM protected_targets WHERE change_id = change.id)
       AND NOT EXISTS (
         SELECT 1 FROM unnest(covered.notice_ids) AS notice(id)
         CROSS JOIN LATERAL (
           SELECT 1 FROM copyright_case_preservation_holds hold
           WHERE hold.copyright_notice_id = notice.id AND hold.released_at IS NULL LIMIT 1
         ) active_hold
       )`,
    [ids, cutoffId, now, budget, lockedNoticeIds],
  )
  return rowCount ?? 0
}
