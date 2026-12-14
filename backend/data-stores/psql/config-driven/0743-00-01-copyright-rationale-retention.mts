export default function createCopyrightRationaleRetention(): string {
  return `
CREATE OR REPLACE FUNCTION fn_copyright_decision_rationale_retention_eligible(
  rationale copyright_decision_rationales, cutoff_at timestamptz
) RETURNS boolean LANGUAGE sql STABLE AS $function$
  WITH retention_bound AS (
    SELECT LEAST(cutoff_at,
      ((transaction_timestamp() AT TIME ZONE 'UTC') - INTERVAL '6 years') AT TIME ZONE 'UTC'
    ) AS eligible_before_at
  )
  SELECT uuid_extract_timestamp(rationale.id) < retention_bound.eligible_before_at
    AND rationale.copyright_notice_id IS NULL AND (
    (rationale.copyright_notice_email_intake_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM copyright_notice_email_intakes receipt
        WHERE receipt.id = rationale.copyright_notice_email_intake_id
          AND receipt.copyright_notice_id IS NULL
          AND receipt.review_decision = 'rejected'
          AND receipt.reviewed_at < retention_bound.eligible_before_at)
      AND NOT EXISTS (SELECT 1 FROM copyright_notice_delivery_work_items delivery
        WHERE delivery.copyright_notice_email_intake_id = rationale.copyright_notice_email_intake_id
          AND (delivery.state IN ('pending', 'claimed') OR delivery.updated_at >= retention_bound.eligible_before_at)))
    OR (rationale.copyright_repeat_infringer_review_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM copyright_repeat_infringer_reviews review
        WHERE review.id = rationale.copyright_repeat_infringer_review_id
          AND NOT EXISTS (SELECT 1 FROM user_legal_preservation_holds held
            WHERE held.account_user_id = review.account_user_id AND held.released_at IS NULL)))
    OR (rationale.account_user_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM user_legal_preservation_holds held
        WHERE held.account_user_id = rationale.account_user_id
          AND (held.released_at IS NULL OR held.released_at >= retention_bound.eligible_before_at)))
  ) FROM retention_bound
$function$;
COMMENT ON FUNCTION fn_copyright_decision_rationale_retention_eligible(copyright_decision_rationales, timestamptz)
  IS 'Retires six-calendar-year case-free attempts while preserving scoped legal holds. The case purge owns rationale attached directly or through a linked intake.';
`
}
