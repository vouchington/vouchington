import sql from 'sql-template-strings'
import {
  copyrightNoticesAdditionalMaxValues,
  getCopyrightNoticesWorkLimit,
} from './work-limits.mts'

export function buildPendingCopyrightFormEffectDispatchesQuery(
  afterId: string | undefined,
  ids: readonly string[] | undefined,
  limit: number,
) {
  const field = 'agent_form_effect_inspected_row_cap'
  const cap = sql`LEAST(${getCopyrightNoticesWorkLimit(field)}::integer, ${copyrightNoticesAdditionalMaxValues[field]}::integer)`
  // Keep the cap row as a continuation marker, including when it has no effect.
  // The unique submission intake and latest attempt already identify the current screening.
  // Apply the remaining fn_current_copyright_form_screening checks here to avoid a second lookup.
  return sql`/* getPendingCopyrightFormEffectDispatches */
    SELECT id, is_pending, reached_scan_cap
    FROM (
      SELECT intake.copyright_notice_submission_id AS id, (
          SELECT EXISTS (
            SELECT TRUE
            FROM copyright_notice_submissions submission
            JOIN copyright_notices notice ON notice.id = intake.copyright_notice_id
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
            WHERE submission.id = intake.copyright_notice_submission_id
              AND intake.requester_user_id IS NOT NULL
              AND submission.kind = 'notice'
              AND submission.source_kind = 'signed_in_form'
              AND notice.evidence_erased_at IS NULL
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
          )
          FROM (
            SELECT attempt.state, attempt.copyright_notice_form_screening_id
            FROM copyright_notice_form_screening_work_items attempt
            WHERE attempt.copyright_notice_form_intake_id = intake.id
            ORDER BY attempt.attempt_number DESC LIMIT 1
          ) execution
          JOIN copyright_notice_form_screenings screening
            ON screening.id = execution.copyright_notice_form_screening_id
          WHERE execution.state = 'completed'
            AND screening.recommendation = 'not_obviously_invalid'
      ) IS TRUE AS is_pending,
        row_number() OVER (ORDER BY intake.copyright_notice_submission_id) = `
    .append(cap)
    .append(sql` AS reached_scan_cap
      FROM copyright_notice_form_intakes intake
      WHERE intake.copyright_notice_submission_id > COALESCE(${afterId ?? null}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
    `)
    .append(
      ids === undefined
        ? sql``
        : sql`AND intake.copyright_notice_submission_id = ANY(${[...ids]}::uuid[])`,
    )
    .append(sql`
    ORDER BY intake.copyright_notice_submission_id
    LIMIT `)
    .append(cap).append(sql`
    ) inspected
    WHERE is_pending OR reached_scan_cap
    ORDER BY id
    LIMIT ${limit + 1}`)
}
