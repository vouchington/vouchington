import { beginTransaction } from '@data-stores/psql'

export const RECOVERY_ANALYZE_SQL = `/* analyzeCopyrightDecisionRecovery */
  ANALYZE copyright_notices, copyright_notice_submissions, copyright_notice_form_intakes,
    copyright_notice_form_intake_reviews, copyright_notice_email_intake_receipts,
    copyright_notice_email_intake_notice_links`

/**
 * Deletes every deletable row created by `seedCopyrightDecisionRecovery` so the shared
 * explain-analyze shard stays clean. `copyright_notice_email_intake_receipts` is retained
 * unconditionally by `fn_reject_copyright_email_receipt_current_review`, and its seeded
 * `review_retirement_check_at` sits 30 days in the future so retirement sweeps skip it.
 */
export async function cleanupCopyrightDecisionRecovery(
  allNoticeIds: string[],
  emailReceiptIds: string[],
): Promise<void> {
  if (allNoticeIds.length === 0) return
  await using transaction = await beginTransaction()
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:scope */
      SELECT set_config('app.copyright_case_purge_notice_id', $1::text, true),
        set_config('app.copyright_operational_retention', 'on', true)`,
    [allNoticeIds[0]],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:lifecyclePermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_lifecycle_changes', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:lifecycle */
      DELETE FROM copyright_notice_lifecycle_changes WHERE copyright_notice_id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:subPointerPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_submissions', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:subPointers */
      UPDATE copyright_notice_submissions
      SET current_assessment_identity_id = NULL,
        current_assessment_is_substantially_compliant = NULL,
        current_assessed_at = NULL,
        current_assessed_by_id = NULL,
        current_assessment_form_screening_id = NULL
      WHERE copyright_notice_id = ANY($1::uuid[])
        AND current_assessment_identity_id IS NOT NULL`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:assessmentsPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_submission_assessments', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:assessments */
      DELETE FROM copyright_notice_submission_assessments WHERE copyright_notice_id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:assessmentIdsPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_submission_assessment_identities', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:assessmentIds */
      DELETE FROM copyright_notice_submission_assessment_identities WHERE copyright_notice_id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:formReviewsPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_form_intake_reviews', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:formReviews */
      DELETE FROM copyright_notice_form_intake_reviews
      WHERE copyright_notice_form_intake_id IN (
        SELECT id FROM copyright_notice_form_intakes WHERE copyright_notice_id = ANY($1::uuid[])
      )`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:formIntakesPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_form_intakes', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:formIntakes */
      DELETE FROM copyright_notice_form_intakes WHERE copyright_notice_id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:emailLinksPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_email_intake_notice_links', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:emailLinks */
      DELETE FROM copyright_notice_email_intake_notice_links WHERE copyright_notice_id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:emailIntakesPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_email_intakes', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:emailIntakes */
      DELETE FROM copyright_notice_email_intakes WHERE id = ANY($1::uuid[])`,
    [emailReceiptIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:storagePermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_storage_objects', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:storage */
      DELETE FROM copyright_notice_storage_objects WHERE id = ANY($1::uuid[])`,
    [emailReceiptIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:subsPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_submissions', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:subs */
      DELETE FROM copyright_notice_submissions WHERE copyright_notice_id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:threadRetentionPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_thread_retention_activities', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:threadRetention */
      DELETE FROM copyright_notice_thread_retention_activities WHERE copyright_notice_id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:noticesPermit */
      SELECT set_config('app.copyright_case_purge_table', 'copyright_notices', true)`,
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:notices */
      DELETE FROM copyright_notices WHERE id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:parties */
      DELETE FROM copyright_notice_party_identities WHERE copyright_notice_id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(
    `/* cleanupCopyrightDecisionRecovery:noticeIdentities */
      DELETE FROM retained_copyright_notice_identities WHERE id = ANY($1::uuid[])`,
    [allNoticeIds],
  )
  await transaction(RECOVERY_ANALYZE_SQL)
  await transaction.commit()
}
