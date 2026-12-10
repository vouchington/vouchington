import type { TransactionQuery } from '@data-stores/psql'

type DisputeNoticeCoverage = {
  change_id: string
  notice_ids: string[]
  overflow: boolean
  used_full_budget: boolean
}

/**
 * Walk the ordered history page until the next dispute exceeds the remaining target budget.
 * The inner limits let the indexed placement and target probes stop before deduplication.
 */
export async function listReviewDisputeCopyrightNotices(
  query: TransactionQuery,
  ids: string[],
  cutoffId: string,
  now: Date,
  budget: number,
): Promise<DisputeNoticeCoverage[]> {
  const { rows } = await query<DisputeNoticeCoverage>(
    `/* listReviewDisputeCopyrightNotices */
     WITH RECURSIVE eligible AS MATERIALIZED (
       SELECT row_number() OVER (ORDER BY change.id) AS position, change.id, dispute.post_id
       FROM review_dispute_lifecycle_changes change
       JOIN review_disputes dispute ON dispute.id = change.review_dispute_id
       WHERE change.id = ANY($1::uuid[]) AND change.id < $2::uuid
         AND dispute.resolved_at IS NOT NULL
         AND GREATEST(dispute.resolved_at, dispute.sent_at) < $3::timestamptz - INTERVAL '6 months'
     ), coverage AS (
       SELECT 0::bigint AS position, NULL::uuid AS change_id, ARRAY[]::uuid[] AS notice_ids,
         $4::integer AS remaining, false AS overflow, false AS used_full_budget
       UNION ALL
       SELECT eligible.position, eligible.id, targets.ids,
         coverage.remaining - cardinality(targets.ids),
         cardinality(placements.ids) > $4 OR cardinality(targets.ids) > coverage.remaining,
         coverage.remaining = $4
       FROM coverage
       JOIN eligible ON eligible.position = coverage.position + 1
       CROSS JOIN LATERAL (
         SELECT ARRAY(
           SELECT placement_id FROM image_placements
           WHERE post_id = eligible.post_id ORDER BY image_id LIMIT ($4 + 1)
         ) AS ids
         LIMIT 1
       ) placements
       CROSS JOIN LATERAL (
         SELECT CASE WHEN cardinality(placements.ids) > $4 THEN ARRAY[]::uuid[]
         ELSE ARRAY(
           SELECT limited.copyright_notice_id
           FROM (
             SELECT target.copyright_notice_id
             FROM unnest(placements.ids) AS placement(id)
             CROSS JOIN LATERAL (
               SELECT copyright_notice_id FROM copyright_notice_targets
               WHERE placement_id = placement.id
               ORDER BY placement_revision LIMIT ($4 + 1)
             ) target
             LIMIT ($4 + 1)
           ) limited
           LIMIT (coverage.remaining + 1)
         ) END AS ids
         LIMIT 1
       ) targets
       WHERE NOT coverage.overflow
     )
     SELECT change_id, notice_ids, overflow, used_full_budget
     FROM coverage WHERE position > 0 ORDER BY position`,
    [ids, cutoffId, now, budget],
  )
  return rows
}
