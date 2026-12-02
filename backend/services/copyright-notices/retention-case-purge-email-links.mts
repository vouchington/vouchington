import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { drainCopyrightEmailAncestorOwnership } from './email-ancestor-live-ownership.mts'

/** Noninitial links leave one at a time after their private child paths. */
export const COPYRIGHT_CASE_EMAIL_LINK_DELETE_TABLE = 'copyright_notice_email_intake_notice_links'
export const COPYRIGHT_CASE_EMAIL_ANCESTRY_DETACH_TABLE = 'copyright_notice_email_message_ancestors'

/** One exclusive thread link and its private intake, after its child pages drained. */
export async function deleteCopyrightCaseEmailThreadLinkPage(
  query: TransactionQuery,
  noticeId: string,
  pageSize: number,
): Promise<boolean> {
  const { rows } = await query<{ link_id: string; intake_id: string | null }>(sql`
    /* readCopyrightCaseEmailThreadLinkPage */
    SELECT link.id AS link_id,
      CASE WHEN receipt.erased_at IS NULL THEN link.live_intake_id END AS intake_id
    FROM copyright_notice_email_intake_notice_links link
    JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = link.copyright_notice_email_intake_receipt_id
    WHERE link.copyright_notice_id = ${noticeId}::uuid AND link.link_kind = 'thread'
    ORDER BY link.id LIMIT 1`)
  const row = rows[0]
  if (!row) return false
  if (
    row.intake_id &&
    (await detachCopyrightCaseEmailAncestry(query, noticeId, row.intake_id, pageSize))
  )
    return true
  // ast-grep-ignore: no-three-sequential-awaits -- set the link-table permit before its guarded DELETE; finish that DELETE before switching permits and deleting its FK-dependent intake
  await query(sql`/* scopeCopyrightCaseEmailThreadLink */
    SELECT set_config('app.copyright_case_purge_notice_id', ${noticeId}, true),
      set_config('app.copyright_case_purge_table', ${COPYRIGHT_CASE_EMAIL_LINK_DELETE_TABLE}, true)`)
  await query(sql`/* deleteCopyrightCaseEmailThreadLink */
    DELETE FROM copyright_notice_email_intake_notice_links
    WHERE id = ${row.link_id}::uuid AND copyright_notice_id = ${noticeId}::uuid`)
  if (!row.intake_id) return true
  await query(sql`/* scopeCopyrightCaseEmailThreadIntake */
    SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_email_intakes', true),
      set_config('app.copyright_operational_retention', 'on', true)`)
  await query(sql`/* deleteCopyrightCaseEmailThreadIntake */
    DELETE FROM copyright_notice_email_intakes WHERE id = ${row.intake_id}::uuid`)
  return true
}

/** Case purge preserves receipt ancestry when it deletes a linked private intake. */
export async function detachCopyrightCaseEmailAncestry(
  query: TransactionQuery,
  noticeId: string,
  intakeId: string,
  pageSize: number,
): Promise<boolean> {
  await query(sql`/* scopeCopyrightCaseEmailAncestry */
    SELECT set_config('app.copyright_case_purge_notice_id', ${noticeId}, true),
      set_config('app.copyright_case_purge_table', ${COPYRIGHT_CASE_EMAIL_ANCESTRY_DETACH_TABLE}, true),
      set_config('app.copyright_operational_retention', 'on', true)`)
  const outgoing = await drainCopyrightEmailAncestorOwnership(
    query,
    intakeId,
    'reply',
    pageSize,
    'all',
  )
  if (outgoing > 0) return true
  return (
    (await drainCopyrightEmailAncestorOwnership(query, intakeId, 'ancestor', pageSize, 'all')) > 0
  )
}
