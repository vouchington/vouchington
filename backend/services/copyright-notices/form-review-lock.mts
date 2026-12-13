import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { LockedCopyrightCase } from './case-write-lock.mts'

/** Serialize screening, review, and evidence erasure on the case that owns the form. */
export async function lockCopyrightFormReview(
  intakeId: string,
  query: TransactionQuery,
): Promise<LockedCopyrightCase | null> {
  const { rows: intakes } = await query<{ copyright_notice_id: string }>(sql`
    /* lockCopyrightFormReview:caseId */
    SELECT copyright_notice_id FROM copyright_notice_form_intakes WHERE id = ${intakeId}
  `)
  if (!intakes[0]) return null
  const noticeId = intakes[0].copyright_notice_id
  // lock-reason: prevents: screening or deciding a form after erasure; writer: case evidence erasure.
  const { rows } = await query(sql`/* lockCopyrightFormReview */
    SELECT id FROM copyright_notices WHERE id = ${noticeId} AND evidence_erased_at IS NULL FOR UPDATE
  `)
  return rows.length === 1 ? ({ noticeId } as LockedCopyrightCase) : null
}
