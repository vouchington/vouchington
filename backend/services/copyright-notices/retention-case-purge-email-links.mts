import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Clear case scope and evidence while leaving the permanent SES replay key in place. */
export async function clearCopyrightCaseEmailIntake(
  query: TransactionQuery,
  intakeId: string,
  noticeId: string,
): Promise<void> {
  await unlinkCopyrightCaseEmailObject(query, intakeId, noticeId)
  await query(sql`/* clearCopyrightCaseEmailIntake */
    UPDATE copyright_notice_email_intakes SET
      copyright_notice_id = NULL, link_kind = NULL,
      correspondence_action = NULL, correspondence_kind = NULL,
      correspondence_submission_id = NULL, correspondence_message_id = NULL,
      correspondence_reviewed_at = NULL, correspondence_reviewed_by_id = NULL,
      correspondence_rationale_ciphertext = NULL, correspondence_manual_fallback_reason_ciphertext = NULL,
      erased_at = COALESCE(erased_at, CURRENT_TIMESTAMP),
      parse_status = NULL, parsed_at = NULL,
      sender_email_ciphertext = NULL, sender_name_ciphertext = NULL,
      subject_ciphertext = NULL, body_ciphertext = NULL, message_id_ciphertext = NULL,
      reply_references_ciphertext = NULL, error_ciphertext = NULL, attachments = NULL,
      current_recommendation_identity_id = NULL,
      recommendation_completed_at = NULL, review_decision = NULL, reviewed_at = NULL,
      reviewed_by_id = NULL, review_rationale_ciphertext = NULL,
      has_failed_rejection_reply = false, has_failed_information_reply = false
    WHERE id = ${intakeId} AND copyright_notice_id = ${noticeId}`)
}

async function unlinkCopyrightCaseEmailObject(
  query: TransactionQuery,
  intakeId: string,
  noticeId: string,
): Promise<void> {
  await query(sql`/* scopeCopyrightCaseEmailIntakeErasure */
    SELECT set_config('app.copyright_case_purge_notice_id', ${noticeId}, true),
      set_config('app.copyright_case_purge_table', 'copyright_notice_email_intakes', true),
      set_config('app.copyright_retention_erasure', 'on', true)`)
  // no-mistakes-disable-next-line postgres-conflict-ordering: Only this session writes the temporary UUID primary key, one intake at a time (jongleberry/no-mistakes#8190).
  await query(sql`/* clearCopyrightCaseEmailIntakeObject */
    WITH detached AS (
      UPDATE copyright_notice_email_intakes SET raw_storage_object_id = NULL
      WHERE id = ${intakeId} AND copyright_notice_id = ${noticeId}
        AND raw_storage_object_id IS NOT NULL
      RETURNING OLD.raw_storage_object_id
    )
    INSERT INTO pg_temp.copyright_purge_objects (id)
    SELECT raw_storage_object_id FROM detached
    ON CONFLICT (id) DO NOTHING`)
}

export async function deleteCopyrightCaseEmailThreadLinkPage(
  query: TransactionQuery,
  noticeId: string,
): Promise<boolean> {
  const { rows } = await query<{ id: string }>(sql`
    /* readCopyrightCaseEmailThreadLinkPage */
    SELECT id FROM copyright_notice_email_intakes
    WHERE copyright_notice_id = ${noticeId} AND link_kind = 'thread'
    ORDER BY id LIMIT 1`)
  if (!rows[0]) return false
  await clearCopyrightCaseEmailIntake(query, rows[0].id, noticeId)
  return true
}
