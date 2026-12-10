import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { lockCopyrightActionGenerationForWrite } from './action-delivery-generation.mts'

/** Serialize screening, review, and evidence erasure on the case that owns the form. */
export async function lockCopyrightFormReview(
  intakeId: string,
  query: TransactionQuery,
): Promise<boolean> {
  const { rows: intakes } = await query<{ copyright_notice_id: string }>(sql`
    /* lockCopyrightFormReview:caseId */
    SELECT copyright_notice_id FROM copyright_notice_form_intakes WHERE id = ${intakeId}
  `)
  if (!intakes[0]) return false
  const noticeId = intakes[0].copyright_notice_id
  await lockCopyrightActionGenerationForWrite(noticeId, query)
  // lock-reason: serialize form screening and staff decisions with case evidence erasure.
  const { rows } = await query(sql`/* lockCopyrightFormReview */
    SELECT id FROM copyright_notices WHERE id = ${noticeId} AND evidence_erased_at IS NULL FOR UPDATE
  `)
  return rows.length === 1
}
