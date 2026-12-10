import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { drainBatchedWrite } from './bounded-reads.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'
import { clearCopyrightCaseEmailIntake } from './retention-case-purge-email-links.mts'

/** Fixed replay anchors then root, with each table scoped in this transaction. */
export const COPYRIGHT_CASE_FINAL_TAIL_DELETE_ORDER = [
  'copyright_notice_email_intakes',
  'copyright_notice_form_intakes',
  'copyright_territorial_notice_receipts',
  'copyright_notice_submissions',
  'copyright_territorial_decision_identities',
  'copyright_notices',
] as const
/**
 * The admission anchors are unique by case and kind, and territorial receipts
 * are unique by case and the two territorial jurisdictions. They stay intact
 * until this transaction so an initial request still replays its original result.
 */
export async function deleteCopyrightCaseFinalTail(
  query: TransactionQuery,
  noticeId: string,
): Promise<void> {
  const { rows: initialIntakes } = await query<{
    id: string
  }>(sql`/* readCopyrightCaseFinalEmailIntake */
    SELECT id FROM copyright_notice_email_intakes
    WHERE copyright_notice_id = ${noticeId} AND link_kind = 'initial'`)
  if (initialIntakes[0]) await clearCopyrightCaseEmailIntake(query, initialIntakes[0].id, noticeId)

  // ast-grep-ignore: no-three-sequential-awaits -- set each replay-anchor table permit before its guarded DELETE; finish each FK-ordered deletion before authorizing the next table
  await query(sql`/* scopeCopyrightCaseFinalFormIntake */
    SELECT set_config('app.copyright_case_purge_notice_id', ${noticeId}, true),
      set_config('app.copyright_case_purge_table', ${COPYRIGHT_CASE_FINAL_TAIL_DELETE_ORDER[1]}, true)`)
  await query(sql`/* deleteCopyrightCaseFinalFormIntake */
    DELETE FROM copyright_notice_form_intakes
    WHERE copyright_notice_id = ${noticeId}::uuid`)

  await query(sql`/* scopeCopyrightCaseFinalTerritorialReceipts */
    SELECT set_config('app.copyright_case_purge_table', ${COPYRIGHT_CASE_FINAL_TAIL_DELETE_ORDER[2]}, true)`)
  await query(sql`/* deleteCopyrightCaseFinalTerritorialReceipts */
    DELETE FROM copyright_territorial_notice_receipts
    WHERE copyright_notice_id = ${noticeId}::uuid`)

  await query(sql`/* scopeCopyrightCaseFinalSubmission */
    SELECT set_config('app.copyright_case_purge_table', ${COPYRIGHT_CASE_FINAL_TAIL_DELETE_ORDER[3]}, true)`)
  await query(sql`/* deleteCopyrightCaseFinalSubmission */
    DELETE FROM copyright_notice_submissions
    WHERE id IN (
      SELECT id FROM copyright_notice_submissions
      WHERE copyright_notice_id = ${noticeId}::uuid
        AND kind = 'notice' AND source_kind <> 'staff'
      ORDER BY id ASC
      LIMIT 1
    )`)

  const deleteDecisionIdentityBatch = async (limit: number): Promise<number> => {
    const { rowCount } = await query(sql`/* deleteCopyrightCaseFinalDecisionIdentity */
      DELETE FROM copyright_territorial_decision_identities
      WHERE id IN (
        SELECT id FROM copyright_territorial_decision_identities
        WHERE copyright_notice_id = ${noticeId}::uuid
        ORDER BY id ASC
        LIMIT ${limit}
      )`)
    return rowCount ?? 0
  }

  // The final result remains on the case through every earlier page. Null the
  // current FK only inside the same transaction that removes its case root.
  // ast-grep-ignore: no-three-sequential-awaits -- set the notice permit before cutting current decision FK pointers; remove decision identities after that cut, then delete the notice root
  await query(sql`/* scopeCopyrightCaseFinalNoticePointer */
    SELECT set_config('app.copyright_case_purge_table', 'copyright_notices', true)`)
  await query(sql`/* cutCopyrightCaseFinalNoticePointer */
    UPDATE copyright_notices SET
      current_territorial_decision_identity_id = NULL,
      territorial_authorizing_assessment_identity_id = NULL,
      territorial_decision_outcome = NULL,
      territorial_decided_at = NULL,
      territorial_decided_by_id = NULL,
      territorial_rationale_ciphertext = NULL,
      territorial_public_explanation_ciphertext = NULL
    WHERE id = ${noticeId}::uuid`)

  await query(sql`/* scopeCopyrightCaseFinalDecisionIdentity */
    SELECT set_config('app.copyright_case_purge_table', ${COPYRIGHT_CASE_FINAL_TAIL_DELETE_ORDER[4]}, true)`)
  await drainBatchedWrite(getCopyrightSweepLimits().batchSize, deleteDecisionIdentityBatch) // no-mistakes-disable-line query-reached-per-item: drainBatchedWrite runs one bounded batch statement of the configured size at a time until a short batch; each batch sees the previous batch's writes

  await query(sql`/* scopeCopyrightCaseFinalNotice */
    SELECT set_config('app.copyright_case_purge_table', ${COPYRIGHT_CASE_FINAL_TAIL_DELETE_ORDER[5]}, true)`)
  await query(sql`/* deleteCopyrightCaseFinalNotice */
    DELETE FROM copyright_notices WHERE id = ${noticeId}::uuid`)
  // no-mistakes-disable-next-line query-reached-per-item: Each call deletes one bounded page for this case before removing its retained anchor.
  await drainBatchedWrite(getCopyrightSweepLimits().batchSize, async limit => {
    const { rowCount } = await query(sql`/* deleteCopyrightCaseFinalParties */
      DELETE FROM copyright_notice_party_identities
      WHERE (copyright_notice_id, account_user_id) IN (
        SELECT copyright_notice_id, account_user_id FROM copyright_notice_party_identities
        WHERE copyright_notice_id = ${noticeId}::uuid ORDER BY account_user_id LIMIT ${limit}
      )`)
    return rowCount ?? 0
  })
  await query(sql`/* deleteCopyrightCaseFinalIdentity */
    DELETE FROM retained_copyright_notice_identities WHERE id = ${noticeId}::uuid`)
}
