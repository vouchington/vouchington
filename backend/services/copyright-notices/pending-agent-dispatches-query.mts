import sql from 'sql-template-strings'
import {
  copyrightNoticesAdditionalMaxValues,
  getCopyrightNoticesWorkLimit,
} from './work-limits.mts'

export function buildPendingFormScreeningDispatchesQuery(
  after: string | undefined,
  ids: readonly string[] | undefined,
  limit: number,
) {
  const field = 'agent_form_screening_inspected_row_cap'
  const cap = sql`LEAST(${getCopyrightNoticesWorkLimit(field)}::integer, ${copyrightNoticesAdditionalMaxValues[field]}::integer)`
  // The cap row can advance the cursor even when it has no dispatch.
  return sql`/* getPendingCopyrightAgentDispatches */
    SELECT intake.copyright_notice_submission_id AS id, execution.is_pending, intake.reached_scan_cap
    FROM (
      SELECT id, copyright_notice_id, copyright_notice_submission_id,
        row_number() OVER (ORDER BY copyright_notice_submission_id) = `
    .append(cap)
    .append(sql` AS reached_scan_cap
      FROM copyright_notice_form_intakes
      WHERE true
        `)
    .append(after ? sql`AND copyright_notice_submission_id > ${after}::uuid` : sql``)
    .append(
      ids === undefined
        ? sql``
        : sql`AND copyright_notice_submission_id = ANY(${[...ids]}::uuid[])`,
    )
    .append(sql`
      ORDER BY copyright_notice_submission_id
      LIMIT `)
    .append(cap).append(sql`
    ) intake
    LEFT JOIN LATERAL (
      SELECT CASE WHEN attempt.state = 'failed' OR (attempt.state = 'pending' AND (
        attempt.execution_started_at IS NULL OR EXISTS (
          SELECT 1 FROM copyright_notice_form_screening_work_items work
          WHERE work.copyright_notice_form_intake_id = intake.id
            AND work.attempt_id = attempt.id AND work.lease_expires_at <= clock_timestamp()
        )
      )) THEN (
        SELECT notice.evidence_erased_at IS NULL
        FROM copyright_notices notice WHERE notice.id = intake.copyright_notice_id
      ) ELSE false END AS is_pending
      FROM copyright_notice_form_screening_attempts attempt
      WHERE attempt.copyright_notice_form_intake_id = intake.id
      ORDER BY attempt.attempt_number DESC LIMIT 1
    ) execution ON true
    WHERE execution.is_pending OR intake.reached_scan_cap
    ORDER BY intake.copyright_notice_submission_id
    LIMIT ${limit + 1}`)
}

export function buildPendingCopyrightAgentDispatchesQuery() {
  return sql`/* getPendingCopyrightAgentDispatches */
    SELECT kind, id FROM (
      SELECT 'email'::text AS kind, intake.id
      FROM copyright_notice_email_intakes intake
      JOIN copyright_notice_email_intake_receipts receipt
        ON receipt.id = intake.id AND receipt.erased_at IS NULL
      JOIN copyright_notice_email_intake_parses parse
        ON parse.copyright_notice_email_intake_id = intake.id AND parse.status = 'succeeded'
      WHERE intake.raw_storage_object_id IS NOT NULL
        AND intake.recommendation_completed_at IS NULL
        AND receipt.review_decision IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_email_intake_notice_links link
        WHERE link.copyright_notice_email_intake_id = intake.id
          AND link.correspondence_action IN ('admitted', 'rejected')
      )
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notice_email_intake_notice_links link
        JOIN copyright_notices erased
          ON erased.id = link.copyright_notice_id AND erased.evidence_erased_at IS NOT NULL
        WHERE link.copyright_notice_email_intake_id = intake.id
      )
      UNION ALL
      SELECT 'appeal'::text AS kind, submission.id
      FROM copyright_notice_submissions submission
      WHERE submission.kind = 'appeal'
        AND NOT EXISTS (
          SELECT 1 FROM copyright_notices erased
          WHERE erased.id = submission.copyright_notice_id AND erased.evidence_erased_at IS NOT NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM copyright_notice_appeal_recommendations recommendation
          WHERE recommendation.copyright_notice_submission_id = submission.id
        )
      UNION ALL
      SELECT 'submission-guidance'::text AS kind, submission.id
      FROM copyright_notice_submissions submission
      WHERE submission.kind IN ('counter_notice', 'court_or_ccb_hold')
        AND NOT EXISTS (
          SELECT 1 FROM copyright_notices erased
          WHERE erased.id = submission.copyright_notice_id AND erased.evidence_erased_at IS NOT NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM copyright_notice_submission_guidance guidance
          WHERE guidance.copyright_notice_submission_id = submission.id
        )
    ) candidates`
}
