import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { seedUser } from '../run-support.mts'

export async function seedCopyrightPendingEnforcementAssessments(
  query: TransactionQuery,
  {
    assessments,
    submissions,
    screenings,
    count,
  }: {
    assessments: string[]
    submissions: string[]
    screenings: string[]
    count: number
  },
) {
  // A foreign-key check plans from the referenced table's statistics. Earlier scenarios clean up and
  // vacuum these tables, so they read as empty and the check plans a sequential scan instead of its
  // unique index. Each of the 10k checks then scans every row inserted so far, which outlasts the
  // statement timeout on a CI runner. ANALYZE counts this transaction's own rows and replans the
  // cached foreign-key checks.
  const identities = await query(
    `/* seedCopyrightPendingEnforcementAssessmentIdentities */
     INSERT INTO copyright_notice_submission_assessment_identities
       (id, copyright_notice_id, copyright_notice_submission_id)
     SELECT assessment_id, submission.copyright_notice_id, submission.id
     FROM unnest($1::uuid[], $2::uuid[]) AS input(assessment_id, submission_id)
       JOIN copyright_notice_submissions submission ON submission.id = submission_id`,
    [assessments, submissions],
  )
  assert.equal(identities.rowCount, count)
  await query(`/* analyzeCopyrightPendingEnforcementAssessmentReferences */
    ANALYZE copyright_notice_submission_assessment_identities, copyright_notice_submissions,
      copyright_notice_form_screenings`)

  const projected = await query(
    `/* seedCopyrightPendingEnforcementAssessments */
     WITH cohort AS (
       SELECT assessment_id, submission_id, screening_id
       FROM unnest($1::uuid[], $2::uuid[], $3::uuid[])
         AS input(assessment_id, submission_id, screening_id)
     ), assessments AS (
       INSERT INTO copyright_notice_submission_assessments
         (id, copyright_notice_id, copyright_notice_submission_id, assessed_at, assessed_by_id,
          is_substantially_compliant, copyright_notice_form_screening_id)
       SELECT identity.id, identity.copyright_notice_id, identity.copyright_notice_submission_id,
         CURRENT_TIMESTAMP, CASE WHEN screening_id IS NULL THEN $4::uuid END,
         screening_id IS NOT NULL, screening_id
       FROM cohort
         JOIN copyright_notice_submission_assessment_identities identity ON identity.id = assessment_id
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
    [assessments, submissions, screenings, seedUser.id],
  )
  assert.equal(projected.rowCount, count)
}
