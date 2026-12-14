import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

type CopyrightEmailIntakeNoticeLink = {
  intakeId: string
  noticeId: string
  linkKind: 'initial' | 'thread'
  matchedReference?: string | null
}

export async function linkCopyrightEmailIntakeToNotice(
  input: CopyrightEmailIntakeNoticeLink,
  transaction?: TransactionQuery,
): Promise<boolean> {
  if (transaction) return linkIntake(transaction, input)
  await using owned = await beginTransaction()
  const linked = await linkIntake(owned, input)
  await owned.commit()
  return linked
}

async function linkIntake(query: TransactionQuery, input: CopyrightEmailIntakeNoticeLink) {
  const { rowCount } = await query(sql`/* seedCopyrightEmailIntakeLink */
    UPDATE copyright_notice_email_intakes SET
      copyright_notice_id = ${input.noticeId}, link_kind = ${input.linkKind},
      correspondence_action = ${input.linkKind === 'thread' ? 'pending' : null}
    WHERE id = ${input.intakeId} AND erased_at IS NULL AND copyright_notice_id IS NULL
  `)
  return rowCount === 1
}
