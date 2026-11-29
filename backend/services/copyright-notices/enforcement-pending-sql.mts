import sql, { type SQLStatement } from 'sql-template-strings'
import { automatedAssessmentSql } from './automated-assessment-sql.mts'
import { territorialAssessmentRevokedSql } from './restriction-reversal-sources-sql.mts'

/**
 * Which automated (clear-screen, not moderator-reviewed) assessments a pending-enforcement query
 * counts. `null` counts none, a Date counts those received since the current on-period began and
 * whose claimant is not suspended, and `'all'` counts every one for the staff queue.
 */
export type AutomaticEnforcementScope = Date | 'all' | null

/**
 * Builds `SELECT <select> FROM ... WHERE ...` over every unrestricted target a notice assessment
 * still owes. Callers append their own filter, ordering and limit; callers executing this fragment
 * alone prepend a leading query annotation.
 *
 * An assessment owes its notice's targets when it is a current, compliant notice assessment whose
 * screening is current and whose form has no rejected review. A target is owed until it has any
 * restriction, active or lifted, so a lifted target is never re-restricted by an assessment that
 * already did its work. The staff queue uses `targetScope: 'any'` because one owed target is enough
 * to include the assessment. An automated assessment owes only what `automaticScope` allows, so the
 * switch, an earlier on-period or a suspended claimant hold it back; pass `'all'` to see them.
 */
export function pendingCopyrightEnforcementSql(
  select: string,
  automaticScope: AutomaticEnforcementScope,
  targetScope: 'all' | 'any' = 'all',
): SQLStatement {
  const since = automaticScope instanceof Date ? automaticScope : null
  const unrestrictedTarget = `NOT EXISTS (
    SELECT 1 FROM copyright_restrictions restriction
    WHERE restriction.copyright_notice_target_id = target.id
  )`
  const targetJoin =
    targetScope === 'any'
      ? `JOIN LATERAL (
        SELECT target.id FROM copyright_notice_targets target
        WHERE target.copyright_notice_id = submission.copyright_notice_id
          AND ${unrestrictedTarget}
        LIMIT 1
      ) target ON true`
      : `JOIN copyright_notice_targets target ON target.copyright_notice_id = submission.copyright_notice_id`
  return sql``
    .append(`SELECT ${select}
    FROM copyright_notice_submissions submission
    CROSS JOIN LATERAL (
      SELECT submission.current_assessment_identity_id AS id,
        uuid_extract_timestamp(submission.current_assessment_identity_id) AS created_at,
        submission.id AS copyright_notice_submission_id,
        submission.current_assessment_is_substantially_compliant AS is_substantially_compliant,
        submission.current_assessment_form_screening_id AS copyright_notice_form_screening_id,
        submission.current_assessed_by_id AS assessed_by_id
    ) assessment
    ${targetJoin}
    WHERE submission.kind = 'notice'
      AND assessment.id IS NOT NULL
      AND assessment.is_substantially_compliant
      AND (`)
    .append(
      // PostgreSQL orders WHERE quals by estimated cost, not source order. Splitting the
      // on-period window out of the claimant-suspension NOT EXISTS makes this clause cheap
      // enough to run ahead of fn_current_copyright_form_screening; maxFunctionCalls guards it.
      sql`${automaticScope === 'all'}::boolean OR NOT (`.append(automatedAssessmentSql())
        .append(sql`) OR (
        ${since}::timestamptz IS NOT NULL
        AND submission.received_at >= ${since}::timestamptz
      ))`),
    )
    .append(`
      AND (assessment.copyright_notice_form_screening_id IS NULL OR
        fn_current_copyright_form_screening(submission.id, assessment.copyright_notice_form_screening_id))
      AND NOT EXISTS (
        SELECT 1
        FROM copyright_notice_form_intakes intake
        JOIN copyright_notice_form_intake_reviews review
          ON review.copyright_notice_form_intake_id = intake.id
        WHERE intake.copyright_notice_submission_id = assessment.copyright_notice_submission_id
          AND NOT review.is_accepted
      )
      AND NOT `)
    .append(territorialAssessmentRevokedSql())
    .append(targetScope === 'all' ? ` AND ${unrestrictedTarget}` : '')
    .append(sql` AND (`)
    .append(
      sql`${automaticScope === 'all'}::boolean OR NOT (`.append(automatedAssessmentSql())
        .append(sql`) OR NOT EXISTS (
        SELECT 1
        FROM copyright_notices claimed_notice
        JOIN user_suspensions suspension
          ON suspension.user_id = claimed_notice.claimant_user_id AND suspension.lifted_at IS NULL
        WHERE claimed_notice.id = submission.copyright_notice_id
      ))`),
    )
}
