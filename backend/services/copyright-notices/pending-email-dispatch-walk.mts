import sql from 'sql-template-strings'

export function buildPendingCopyrightEmailDispatchWalk(
  after: string | undefined,
  inspectedRowCap: number,
  hardMax: number,
) {
  return sql`/* getPendingCopyrightAgentDispatches */
    SELECT intake.id,
      intake.parse_status = 'succeeded' AND intake.raw_storage_object_id IS NOT NULL
        AND intake.recommendation_completed_at IS NULL AND intake.erased_at IS NULL
        AND intake.is_awaiting_review
        AND NOT EXISTS (SELECT 1 FROM copyright_notices erased
          WHERE erased.id = intake.copyright_notice_id AND erased.evidence_erased_at IS NOT NULL)
        AS eligible
    FROM (
      SELECT id, parse_status, raw_storage_object_id, recommendation_completed_at,
        erased_at, is_awaiting_review, copyright_notice_id
      FROM copyright_notice_email_intakes
      WHERE parse_status IS NOT NULL`.append(after ? sql` AND id > ${after}::uuid` : sql``)
    .append(sql`
      ORDER BY id
      LIMIT (SELECT LEAST(${inspectedRowCap}::integer, ${hardMax}::integer))
    ) intake
    ORDER BY intake.id`)
}
