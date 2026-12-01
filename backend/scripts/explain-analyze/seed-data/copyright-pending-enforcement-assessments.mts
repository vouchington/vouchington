import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'

export const PENDING_ENFORCEMENT_TABLES = `copyright_notices, copyright_notice_submissions,
  copyright_notice_targets, copyright_notice_target_images, copyright_notice_form_intakes,
  copyright_notice_form_screenings, copyright_notice_form_screening_attempts,
  copyright_notice_delivery_work_items, copyright_notice_delivery_recipients`

export async function seedCopyrightPendingEnforcementAssessments(
  query: TransactionQuery,
  assessments: string[],
  submissions: string[],
  screenings: string[],
  assessedById: string,
) {
  // The assessment insert fires fn_current_copyright_form_screening once per row, and that function
  // reads the tables above. Their statistics still describe the empty tables, so without this it
  // plans scans that grow with the backlog: 11 s of the 13 s statement at 13,001 rows.
  await query(`/* seedCopyrightPendingEnforcementAnalyze */ ANALYZE ${PENDING_ENFORCEMENT_TABLES}`)
  const projected = await query(
    `/* seedCopyrightPendingEnforcementAssessments */
     WITH cohort AS (
       SELECT assessment_id, submission_id, screening_id, ordinality
       FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) WITH ORDINALITY
         AS input(assessment_id, submission_id, screening_id, ordinality)
     ), identities AS (
       INSERT INTO copyright_notice_submission_assessment_identities
         (id, copyright_notice_id, copyright_notice_submission_id)
       SELECT assessment_id, submission.copyright_notice_id, submission.id
       FROM cohort JOIN copyright_notice_submissions submission ON submission.id = submission_id
       RETURNING id, copyright_notice_id, copyright_notice_submission_id
     ), assessments AS (
       INSERT INTO copyright_notice_submission_assessments
         (id, copyright_notice_id, copyright_notice_submission_id, assessed_at, assessed_by_id,
          is_substantially_compliant, copyright_notice_form_screening_id)
       SELECT id, copyright_notice_id, copyright_notice_submission_id, CURRENT_TIMESTAMP,
         CASE WHEN screening_id IS NULL THEN $4::uuid END,
         screening_id IS NOT NULL, screening_id
       FROM identities JOIN cohort ON assessment_id = id
       RETURNING id, copyright_notice_submission_id, assessed_at, assessed_by_id,
         is_substantially_compliant, copyright_notice_form_screening_id
     )
     UPDATE copyright_notice_submissions submission
     SET current_assessment_identity_id = assessment.id,
         current_assessment_is_substantially_compliant = assessment.is_substantially_compliant,
         current_assessed_at = assessment.assessed_at,
         current_assessed_by_id = assessment.assessed_by_id,
         current_assessment_form_screening_id = assessment.copyright_notice_form_screening_id
     FROM assessments assessment WHERE submission.id = assessment.copyright_notice_submission_id`,
    [assessments, submissions, screenings, assessedById],
  )
  assert.equal(projected.rowCount, assessments.length)
}
