import { beginBoundedTransaction } from '@data-stores/psql'
import type { QueryExecutor, TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { retireCopyrightIntakeDeliveries } from './delivery-live-source.mts'
import {
  copyrightUnlinkedEmailErasureEligibility,
  deleteCopyrightEmailRecommendationPage,
  eraseStorage,
} from './operational-retention-email-intake-operations.mts'

export async function markUnlinkedCopyrightEmailIntakeErased(
  transaction: TransactionQuery,
  intakeId: string,
  cutoff: Date,
): Promise<boolean> {
  // lock-reason: stops a new preservation hold from falling between the eligibility check and
  // private field erasure. Hold placement uses the same intake row before inserting a hold.
  const { rows } = await transaction<{ erased_at: Date | null }>(sql`
    /* markUnlinkedCopyrightEmailIntakeErased:lock */
    SELECT erased_at FROM copyright_notice_email_intakes WHERE id = ${intakeId} FOR UPDATE
  `)
  if (!rows[0]) return false
  if (rows[0].erased_at) return true
  const result = await transaction(
    sql`/* markUnlinkedCopyrightEmailIntakeErased */
    UPDATE copyright_notice_email_intakes intake
    SET erased_at = CURRENT_TIMESTAMP, parse_status = NULL, parsed_at = NULL,
      sender_email_ciphertext = NULL, sender_name_ciphertext = NULL, subject_ciphertext = NULL,
      body_ciphertext = NULL, message_id_ciphertext = NULL, reply_references_ciphertext = NULL,
      error_ciphertext = NULL, attachments = NULL, current_recommendation_identity_id = NULL,
      current_recommendation_output_ciphertext = NULL, recommendation_completed_at = NULL,
      has_failed_rejection_reply = false, has_failed_information_reply = false
    WHERE intake.id = ${intakeId} AND intake.erased_at IS NULL AND `.append(
      copyrightUnlinkedEmailErasureEligibility(cutoff),
    ),
  )
  return result.rowCount === 1
}

/** Delivery state writers update the work item before its intake. The committed marker
 * closes delivery admission while this transaction records retirement without the intake lock. */
export async function retireErasedCopyrightEmailIntakeDeliveries(intakeId: string): Promise<void> {
  await using transaction = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
  })
  await transaction(sql`/* enableUnlinkedCopyrightIntakeDeliveryRetirement */
    SET LOCAL app.copyright_retention_erasure = 'on'`)
  await retireCopyrightIntakeDeliveries(transaction, intakeId)
  await transaction.commit()
}

/** The committed erased marker fences readers and writers before object deletion begins. */
export async function eraseCopyrightEmailIntakeEvidence(
  intakeId: string,
  childLimit: number,
  queryAfterStorage?: (transaction: TransactionQuery) => QueryExecutor,
): Promise<boolean> {
  await using transaction = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
  })
  // lock-reason: prevents deleting an object while staff places an intake preservation hold;
  // writer: placeCopyrightEmailReceiptPreservationHold acquires the intake before writing the hold.
  const { rows } = await transaction<{ raw_storage_object_id: string | null }>(sql`
    /* eraseCopyrightEmailIntakeEvidence:ownedObject */
    SELECT raw_storage_object_id FROM copyright_notice_email_intakes
    WHERE id = ${intakeId} AND erased_at IS NOT NULL FOR UPDATE
  `)
  if (!rows[0]) return true
  const { rowCount: activeHold } =
    await transaction(sql`/* eraseCopyrightEmailIntakeEvidence:hold */
    SELECT 1 FROM copyright_email_receipt_preservation_holds
    WHERE copyright_notice_email_intake_id = ${intakeId} AND released_at IS NULL`)
  if (activeHold) return true
  await transaction(sql`/* enableUnlinkedCopyrightEmailRetention */
    SELECT set_config('app.copyright_retention_erasure', 'on', true),
      set_config('app.copyright_operational_retention', 'on', true)`)
  const storage = await eraseStorage(
    transaction,
    intakeId,
    rows[0].raw_storage_object_id,
    childLimit,
  )
  const remaining = childLimit - storage.scanned
  let complete = false
  if (storage.complete && remaining > 0) {
    const childQuery = queryAfterStorage?.(transaction) ?? transaction
    const deleted = await deleteCopyrightEmailRecommendationPage(childQuery, intakeId, remaining)
    complete = deleted < remaining
  }
  await transaction.commit()
  return complete
}
