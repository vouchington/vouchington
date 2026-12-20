import type { TransactionQuery } from '@data-stores/psql/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'

declare const lockedCase: unique symbol

/** Proof that this transaction locked the case before changes to its evidence. */
export type LockedCopyrightCase = {
  readonly noticeId: string
  readonly [lockedCase]: true
}

/** Serialize work that changes which evidence is eligible for case purge. */
export async function lockCopyrightCaseForWrite(
  noticeId: string,
  query: TransactionQuery,
): Promise<LockedCopyrightCase> {
  // lock-reason: prevents: associating email as its case is purged; writer: manual email association vs purgeCopyrightCase.
  await query(sql`/* lockCopyrightCaseForWrite */
    SELECT id FROM copyright_notices
    WHERE id = ${noticeId} FOR UPDATE
  `)
  return { noticeId } as LockedCopyrightCase
}

/** An email may touch more than one case. Acquire case locks in identity order. */
export async function lockCopyrightCasesForWrite(
  noticeIds: readonly string[],
  query: TransactionQuery,
): Promise<void> {
  // lock-reason: prevents: purging a case while correspondence links several cases; writer: correspondence admission vs purgeCopyrightCase.
  await query(sql`/* lockCopyrightCasesForWrite */
    SELECT id FROM copyright_notices
    WHERE id = ANY(${noticeIds}::uuid[])
    ORDER BY id FOR UPDATE
  `)
}

/** Lock the case a submission belongs to using its immutable foreign key. */
export async function lockCopyrightCaseForSubmission(
  submissionId: string,
  query: TransactionQuery,
): Promise<LockedCopyrightCase> {
  // lock-reason: prevents: assessment writes during case deletion; writer: case purge.
  const { rows } = await query<{ copyright_notice_id: string }>(sql`
    /* lockCopyrightCaseForSubmission */
    SELECT notice.id AS copyright_notice_id
    FROM copyright_notice_submissions submission
    JOIN copyright_notices notice ON notice.id = submission.copyright_notice_id
    WHERE submission.id = ${submissionId}
    FOR UPDATE OF notice
  `)
  assert(rows[0], 404, 'Copyright submission not found')
  return { noticeId: rows[0].copyright_notice_id } as LockedCopyrightCase
}
