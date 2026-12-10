import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Exercise the staff queue after the target intake loses its raw pointer. */
export async function unlinkCopyrightCaseEmailEvidence(
  noticeId: string,
  intakeId: string,
): Promise<void> {
  await using query = await beginTransaction()
  await query(sql`/* scopeCopyrightTestCaseEvidenceUnlink */
    SELECT set_config('app.copyright_case_purge_notice_id', ${noticeId}, true),
      set_config('app.copyright_case_purge_table', 'copyright_notice_email_intakes', true),
      set_config('app.copyright_retention_erasure', 'on', true)`)
  await query(sql`/* unlinkTestCaseEmailEvidence */
    UPDATE copyright_notice_email_intakes SET raw_storage_object_id = NULL
    WHERE id = ${intakeId} AND copyright_notice_id = ${noticeId}`)
  await query.commit()
}
