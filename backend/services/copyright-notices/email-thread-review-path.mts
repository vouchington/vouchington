import type { TransactionQuery } from '@data-stores/psql/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export type CopyrightEmailReviewPath = 'matched_thread' | 'unresolved_thread' | 'initial'

export function copyrightEmailReviewPath(row: {
  link_kind: 'initial' | 'thread' | null
  has_reply_reference: boolean
}): CopyrightEmailReviewPath {
  if (row.link_kind === 'thread') return 'matched_thread'
  if (row.link_kind === null && row.has_reply_reference) return 'unresolved_thread'
  return 'initial'
}

export async function assertCopyrightEmailUnresolvedReply(
  transaction: TransactionQuery,
  intakeId: string,
): Promise<void> {
  const { rows } = await transaction(sql`/* assertCopyrightEmailUnresolvedReply */
    SELECT 1 FROM copyright_notice_email_intakes
    WHERE id = ${intakeId} AND link_kind IS NULL AND reply_references_ciphertext IS NOT NULL
  `)
  assert(!rows[0], 409, 'Associate this reply with its existing copyright case first')
}
