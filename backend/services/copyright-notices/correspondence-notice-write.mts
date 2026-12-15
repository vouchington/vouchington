import sql from 'sql-template-strings'

/** Write each affected case clock in identity order before its correspondence children. */
export function advanceCopyrightCorrespondenceNotices(
  inputs: readonly { noticeId: string; submissionId: string | null }[],
) {
  return sql`
    WITH advanced AS (
    UPDATE copyright_notices notice
    SET last_legal_activity_at = GREATEST(notice.last_legal_activity_at, clock_timestamp())
    WHERE notice.id = ANY(${inputs.map(input => input.noticeId)}::uuid[])
      AND EXISTS (
        SELECT 1 FROM unnest(
          ${inputs.map(input => input.noticeId)}::uuid[],
          ${inputs.map(input => input.submissionId)}::uuid[]
        ) AS input(notice_id, submission_id)
        WHERE input.notice_id = notice.id
          AND (input.submission_id IS NULL OR EXISTS (
            SELECT 1 FROM copyright_notice_submissions submission
            WHERE submission.id = input.submission_id
              AND submission.copyright_notice_id = notice.id
          ))
      )
    RETURNING notice.id
    )
  `
}
