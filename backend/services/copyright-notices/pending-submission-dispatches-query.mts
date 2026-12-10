import sql from 'sql-template-strings'
import {
  copyrightNoticesAdditionalMaxValues,
  getCopyrightNoticesWorkLimit,
} from './work-limits.mts'

export function buildPendingCopyrightSubmissionDispatchesQuery(
  kind: 'appeal' | 'submission-guidance',
  afterId: string | undefined,
  ids: readonly string[] | undefined,
  limit: number,
) {
  const appeal = kind === 'appeal'
  const field = appeal
    ? 'agent_appeal_inspected_row_cap'
    : 'agent_submission_guidance_inspected_row_cap'
  const cap = sql`LEAST(${getCopyrightNoticesWorkLimit(field)}::integer, ${copyrightNoticesAdditionalMaxValues[field]}::integer)`
  const lane = appeal
    ? sql`submission.kind = 'appeal'`
    : sql`submission.kind IN ('counter_notice', 'court_or_ccb_hold')`
  const completed = appeal
    ? sql`SELECT 1 FROM copyright_notice_appeal_recommendations recommendation
          WHERE recommendation.copyright_notice_submission_id = inspected.id AND recommendation.rationale_ciphertext IS NOT NULL`
    : sql`SELECT 1 FROM copyright_notice_submission_guidance guidance
          WHERE guidance.copyright_notice_submission_id = inspected.id AND guidance.guidance_ciphertext IS NOT NULL`

  return sql`/* getPendingCopyrightSubmissionDispatches */
    SELECT inspected.id, pending.is_pending, inspected.reached_scan_cap
    FROM (
      SELECT submission.id, submission.copyright_notice_id,
        row_number() OVER (ORDER BY submission.id) = `
    .append(cap)
    .append(sql` AS reached_scan_cap
      FROM copyright_notice_submissions submission
      WHERE `)
    .append(lane)
    .append(
      sql` AND submission.id > COALESCE(${afterId ?? null}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`,
    )
    .append(ids === undefined ? sql`` : sql` AND submission.id = ANY(${[...ids]}::uuid[])`)
    .append(sql`
      ORDER BY submission.id
      LIMIT `)
    .append(cap)
    .append(sql`
    ) inspected
    LEFT JOIN LATERAL (
      SELECT true AS is_pending
      WHERE NOT EXISTS (`)
    .append(completed).append(sql`)
        AND NOT EXISTS (
          SELECT 1 FROM copyright_notices erased
          WHERE erased.id = inspected.copyright_notice_id AND erased.evidence_erased_at IS NOT NULL
        )
      LIMIT 1
    ) pending ON true
    WHERE pending.is_pending OR inspected.reached_scan_cap
    ORDER BY inspected.id
    LIMIT ${limit + 1}`)
}
