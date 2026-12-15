import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Count only the two late agent outputs asserted by the owning fence tests. */
export async function countTestCopyrightEmailRecommendations(noticeId: string): Promise<number> {
  const { rows } = await read<{ count: number }>(sql`
    /* countTestCopyrightEmailRecommendations */
    SELECT count(*)::integer AS count
    FROM copyright_notice_email_intake_recommendation_identities recommendation
    JOIN copyright_notice_email_intakes link
      ON link.id = recommendation.copyright_notice_email_intake_id
    WHERE link.copyright_notice_id = ${noticeId}::uuid AND recommendation.structured_output_ciphertext IS NOT NULL`)
  return rows[0]?.count ?? 0
}

export async function countTestCopyrightFormScreenings(noticeId: string): Promise<number> {
  const { rows } = await read<{ count: number }>(sql`
    /* countTestCopyrightFormScreenings */
    SELECT count(*)::integer AS count
    FROM copyright_notice_form_screenings screening
    JOIN copyright_notice_form_intakes intake
      ON intake.id = screening.copyright_notice_form_intake_id
    WHERE intake.copyright_notice_id = ${noticeId}::uuid`)
  return rows[0]?.count ?? 0
}

export async function countTestCopyrightAppealRecommendations(
  submissionId: string,
): Promise<number> {
  const { rows } = await read<{ count: number }>(sql`
    /* countTestCopyrightAppealRecommendations */
    SELECT count(*)::integer AS count
    FROM copyright_notice_appeal_recommendations
    WHERE copyright_notice_submission_id = ${submissionId}::uuid AND rationale_ciphertext IS NOT NULL`)
  return rows[0]?.count ?? 0
}

export async function countTestCopyrightSubmissionGuidance(submissionId: string): Promise<number> {
  const { rows } = await read<{ count: number }>(sql`
    /* countTestCopyrightSubmissionGuidance */
    SELECT count(*)::integer AS count
    FROM copyright_notice_submission_guidance
    WHERE copyright_notice_submission_id = ${submissionId}::uuid AND guidance_ciphertext IS NOT NULL`)
  return rows[0]?.count ?? 0
}
