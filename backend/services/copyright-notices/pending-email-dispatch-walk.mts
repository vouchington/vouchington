import sql from 'sql-template-strings'

function pendingEmailIntakeEligibility() {
  return sql`intake.raw_storage_object_id IS NOT NULL
    AND intake.recommendation_completed_at IS NULL
    AND receipt.erased_at IS NULL
    AND receipt.review_decision IS NULL
    AND (
      SELECT link.correspondence_action IN ('admitted', 'rejected') OR (
        SELECT notice.evidence_erased_at IS NOT NULL
        FROM copyright_notices notice WHERE notice.id = link.copyright_notice_id
      )
      FROM copyright_notice_email_intake_notice_links link
      WHERE link.copyright_notice_email_intake_receipt_id = intake.id
    ) IS NOT TRUE`
}

export function buildPendingCopyrightEmailDispatchWalk(
  after: string | undefined,
  inspectedRowCap: number,
  hardMax: number,
) {
  // Walk parses in intake ID order. Only succeeded parses need the other eligibility checks.
  // Resolve the limit once at execution so custom plans also favor the ordered index path.
  return sql`/* getPendingCopyrightAgentDispatches */
    SELECT parse.copyright_notice_email_intake_id AS id,
      CASE WHEN parse.status = 'succeeded' THEN (
        SELECT true
        FROM copyright_notice_email_intakes intake
        JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = intake.id
        WHERE intake.id = parse.copyright_notice_email_intake_id
          AND `
    .append(pendingEmailIntakeEligibility())
    .append(sql`
      ) IS TRUE ELSE false END AS eligible
    FROM (
      SELECT copyright_notice_email_intake_id, status
      FROM copyright_notice_email_intake_parses`)
    .append(after ? sql` WHERE copyright_notice_email_intake_id > ${after}::uuid` : sql``)
    .append(sql`
      ORDER BY copyright_notice_email_intake_id
      LIMIT (SELECT LEAST(${inspectedRowCap}::integer, ${hardMax}::integer))
    ) parse
    ORDER BY id`)
}
