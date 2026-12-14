import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  lockCopyrightActionGenerationForWrite,
  type LockedCopyrightGeneration,
} from './action-delivery-generation.mts'

/** Serialize screening, review, and evidence erasure on the case that owns the form. */
export async function lockCopyrightFormReview(
  intakeId: string,
  query: TransactionQuery,
): Promise<LockedCopyrightGeneration | null> {
  const { rows: intakes } = await query<{ copyright_notice_id: string }>(sql`
    /* lockCopyrightFormReview:caseId */
    SELECT copyright_notice_id FROM copyright_notice_form_intakes WHERE id = ${intakeId}
  `)
  if (!intakes[0]) return null
  const locked = await lockCopyrightActionGenerationForWrite(intakes[0].copyright_notice_id, query)
  // The generation lock serializes form screening and staff decisions with evidence erasure.
  const { rows } = await query(sql`/* lockCopyrightFormReview */
    SELECT id FROM copyright_notices WHERE id = ${locked.noticeId} AND evidence_erased_at IS NULL
  `)
  return rows.length === 1 ? locked : null
}
