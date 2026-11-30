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
      SELECT 'form-screening'::text AS kind, intake.copyright_notice_submission_id AS id
      FROM copyright_notice_form_intakes intake
      JOIN LATERAL (SELECT attempt.id, attempt.state, attempt.execution_started_at
        FROM copyright_notice_form_screening_attempts attempt WHERE attempt.copyright_notice_form_intake_id = intake.id
        ORDER BY attempt.attempt_number DESC LIMIT 1) execution ON true
      WHERE (execution.state = 'failed' OR (execution.state = 'pending'
        AND (execution.execution_started_at IS NULL OR EXISTS (SELECT 1 FROM copyright_notice_form_screening_work_items work WHERE work.attempt_id = execution.id AND work.lease_expires_at <= clock_timestamp()))))
        AND NOT EXISTS (
          SELECT 1 FROM copyright_notices erased
          WHERE erased.id = intake.copyright_notice_id AND erased.evidence_erased_at IS NOT NULL
        )
      UNION ALL
      SELECT 'form-effect'::text AS kind, intake.copyright_notice_submission_id AS id
      FROM copyright_notice_form_intakes intake
      JOIN copyright_notice_submissions submission
        ON submission.id = intake.copyright_notice_submission_id
      JOIN copyright_notices notice ON notice.id = intake.copyright_notice_id
      JOIN LATERAL (SELECT attempt.state, attempt.copyright_notice_form_screening_id
        FROM copyright_notice_form_screening_attempts attempt WHERE attempt.copyright_notice_form_intake_id = intake.id
        ORDER BY attempt.attempt_number DESC LIMIT 1) execution ON execution.state = 'completed'
      JOIN copyright_notice_form_screenings screening
        ON screening.id = execution.copyright_notice_form_screening_id
          AND fn_current_copyright_form_screening(submission.id, screening.id)
      LEFT JOIN LATERAL (
        SELECT submission.current_assessment_identity_id AS id
        WHERE submission.current_assessed_by_id IS NULL
          AND submission.current_assessment_is_substantially_compliant
          AND submission.current_assessment_form_screening_id = screening.id
      ) assessment ON true
      LEFT JOIN LATERAL (
        SELECT submission.current_assessment_identity_id AS id,
          submission.current_assessment_form_screening_id AS copyright_notice_form_screening_id,
          submission.current_assessment_is_substantially_compliant AS is_substantially_compliant
        WHERE submission.current_assessment_identity_id IS NOT NULL
      ) current_assessment ON true
      WHERE submission.source_kind = 'signed_in_form'
        AND NOT EXISTS (
          SELECT 1 FROM copyright_notices erased
          WHERE erased.id = intake.copyright_notice_id AND erased.evidence_erased_at IS NOT NULL
        )
        AND notice.jurisdiction = 'us_dmca'
        AND char_length(notice.claimant_contact_ciphertext) > 0
        AND char_length(btrim(notice.work_description)) > 0
        AND intake.has_good_faith_belief
        AND intake.has_accuracy_authority_under_penalty_of_perjury
        AND char_length(intake.electronic_signature_ciphertext) > 0
        AND EXISTS (
          SELECT 1 FROM copyright_notice_targets target
          JOIN copyright_notice_target_images target_image
            ON target_image.copyright_notice_target_id = target.id
          WHERE target.copyright_notice_id = intake.copyright_notice_id
            AND char_length(btrim(target.hosted_use_url)) > 0
        )
        AND EXISTS (
          SELECT 1 FROM copyright_notice_delivery_work_items receipt
          JOIN copyright_notice_delivery_recipients recipient
            ON recipient.copyright_notice_delivery_work_item_id = receipt.id
          WHERE receipt.copyright_notice_id = intake.copyright_notice_id
            AND receipt.recipient_role = 'claimant' AND receipt.channel = 'email'
            AND receipt.delivery_kind = 'claimant_receipt'
        )
        AND NOT EXISTS (
          SELECT 1 FROM copyright_notice_form_intake_reviews review
          WHERE review.copyright_notice_form_intake_id = intake.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM copyright_automatic_withholding_refusals refusal
          WHERE refusal.copyright_notice_submission_id = submission.id
        )
        AND (current_assessment.id IS NULL OR (
          current_assessment.copyright_notice_form_screening_id IS NOT NULL
          AND current_assessment.is_substantially_compliant
        ))
        AND (
          assessment.id IS NULL OR EXISTS (
            SELECT 1 FROM copyright_notice_targets target
            WHERE target.copyright_notice_id = intake.copyright_notice_id
              AND NOT EXISTS (
                SELECT 1 FROM copyright_restrictions restriction
                WHERE restriction.copyright_notice_target_id = target.id
                  AND restriction.lifted_at IS NULL
                  AND restriction.authorizing_assessment_id IS NOT NULL
              )
              AND NOT EXISTS (
                SELECT 1 FROM copyright_restrictions restriction
                JOIN copyright_notice_submission_assessment_identities authority
                  ON authority.id = restriction.authorizing_assessment_id
                WHERE restriction.copyright_notice_target_id = target.id
                  AND authority.copyright_notice_submission_id = submission.id
                  AND restriction.is_authorizing_assessment_automated
                  AND restriction.lifted_at IS NOT NULL
              )
          )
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
