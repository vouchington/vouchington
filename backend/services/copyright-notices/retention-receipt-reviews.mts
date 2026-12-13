import { beginBoundedTransaction, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { drainBatchedWrite } from './bounded-reads.mts'

function validateReceiptReviewPageSize(batchSize: number): void {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 5_000)
    throw new RangeError('Receipt review page size must be between 1 and 5,000')
}

/** Each tick locks a raw due page before testing links, delivery and preservation. */
export async function sweepCopyrightReceiptReviews(options: {
  batchSize: number
  maxBatches: number
  now?: Date
}): Promise<{ scanned: number; retired: number; hasMore: boolean }> {
  validateReceiptReviewPageSize(options.batchSize)
  if (!Number.isInteger(options.maxBatches) || options.maxBatches < 1 || options.maxBatches > 2_000)
    throw new RangeError('Receipt review batch cap must be between 1 and 2,000')
  let scanned = 0
  let retired = 0
  let hasMore = false
  const before = options.now ?? new Date()
  for (let batch = 0; batch < options.maxBatches; batch += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each raw page commits before the next bounded tick.
    const page = await sweepReceiptReviewPage(options.batchSize, before) // no-mistakes-disable-line query-reached-per-item: each capped receipt review page commits its retirements and deferrals before the next page selects eligible receipts.
    scanned += page.scanned
    retired += page.retired
    hasMore = page.scanned === options.batchSize
    if (!hasMore) break
  }
  return { scanned, retired, hasMore }
}

async function sweepReceiptReviewPage(
  batchSize: number,
  candidateBefore: Date,
): Promise<{ scanned: number; retired: number }> {
  await using transaction = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
  })
  const result = await retireCopyrightReceiptReviewPage(transaction, batchSize, candidateBefore)
  await transaction.commit()
  return result
}

/** Retires one due page within the caller's transaction. */
export async function retireCopyrightReceiptReviewPage(
  transaction: TransactionQuery,
  batchSize: number,
  candidateBefore: Date,
): Promise<{ scanned: number; retired: number }> {
  validateReceiptReviewPageSize(batchSize)
  const { rows: candidates } = await transaction<{
    id: string
  }>(
    sql`/* pageCopyrightReceiptReviewRetirement */
    SELECT id FROM copyright_notice_email_intakes
    WHERE review_decision IS NOT NULL
      AND review_retirement_check_at <= ${candidateBefore}
      AND reviewed_at <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC' - make_interval(years => 6)) AT TIME ZONE 'UTC'
    ORDER BY review_retirement_check_at, reviewed_at, id
    LIMIT ${batchSize} FOR UPDATE SKIP LOCKED`,
  )
  if (candidates.length === 0) return { scanned: 0, retired: 0 }
  // A new statement sees mutations committed before the receipt lock. Later FK inserts on the
  // receipt wait for this transaction, so a late link cannot race the final fact clear.
  await transaction(sql`/* enableCopyrightReceiptReviewRetirement */
    SELECT set_config('app.copyright_receipt_review_retirement', 'on', true)`)
  const ids = candidates.map(candidate => candidate.id)
  // Children first, in their own statement: the hold trigger must still see the final review facts.
  // no-mistakes-disable-next-line query-reached-per-item: each capped delete drains child holds while their final review facts still exist for the hold trigger.
  await drainBatchedWrite(batchSize, async limit => {
    const { rowCount } = await transaction(sql`/* deleteExpiredCopyrightReceiptPreservationHolds */
      -- no-mistakes-bound postgres-bounded-statements rows<=5000: The limited subquery selects hold primary keys. The page validates the batch size before running any SQL.
      DELETE FROM copyright_email_receipt_preservation_holds
      WHERE copyright_notice_email_intake_id = ANY(${ids}::uuid[])
        AND id IN (
          SELECT hold.id
          FROM copyright_email_receipt_preservation_holds hold
          WHERE hold.copyright_notice_email_intake_id = ANY(${ids}::uuid[])
            AND hold.released_at <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC' - make_interval(years => 6)) AT TIME ZONE 'UTC'
            AND fn_copyright_receipt_review_retirement_eligible(hold.copyright_notice_email_intake_id)
          LIMIT ${limit}
        )`)
    return rowCount ?? 0
  })
  // Filter the locked page before probing either child index. Recheck in each statement
  // and abort if any changed child belongs to a receipt that did not retire.
  const changedReceipts = new Set<string>()
  // no-mistakes-disable-next-line query-reached-per-item: Each write deletes one bounded child page of the locked receipt batch.
  await drainBatchedWrite(batchSize, async limit => {
    const { rows: deleted } = await transaction<{
      id: string
    }>(sql`/* deleteExpiredStandaloneCopyrightEmailReviews */
      -- A bounded array keeps the target lookup on review IDs instead of joining the whole partition.
      DELETE FROM copyright_notice_email_intake_reviews
      WHERE id = ANY(ARRAY(
        SELECT review.id FROM copyright_notice_email_intake_reviews review
        WHERE review.copyright_notice_email_intake_id = ANY(ARRAY(
          SELECT id FROM unnest(${ids}::uuid[]) AS candidate(id)
          WHERE fn_copyright_receipt_review_retirement_eligible(id)
        ))
          AND review.id < fn_min_uuidv7(CURRENT_TIMESTAMP)
          AND review.promoted_copyright_notice_id IS NULL
        ORDER BY review.id LIMIT ${limit}
      ))
      RETURNING copyright_notice_email_intake_id AS id`)
    for (const row of deleted) changedReceipts.add(row.id)
    return deleted.length
  })
  // Erase reviewed ciphertext while the intake still carries the facts checked by the trigger.
  const { rows: erased } = await transaction<{
    id: string
  }>(sql`/* deleteRetiredCopyrightReviewedRecommendations */
    UPDATE copyright_notice_email_intake_recommendation_identities
    SET structured_output_ciphertext = NULL, is_retained_for_review = false
    WHERE copyright_notice_email_intake_id IN (
      SELECT id FROM unnest(${ids}::uuid[]) AS candidate(id)
      WHERE fn_copyright_receipt_review_retirement_eligible(id)
      LIMIT ${batchSize}
    )
      AND is_retained_for_review
    RETURNING copyright_notice_email_intake_id AS id`)
  for (const row of erased) changedReceipts.add(row.id)
  const { rows } = await transaction<{
    id: string
    retired: boolean
  }>(sql`/* retireCopyrightReceiptReviewPage */
    UPDATE copyright_notice_email_intakes receipt
    SET (
      review_decision,
      reviewed_at,
      reviewed_by_id,
      review_rationale_ciphertext,
      review_retirement_check_at
    ) = (
      SELECT
        CASE WHEN may_retire THEN NULL ELSE receipt.review_decision END,
        CASE WHEN may_retire THEN NULL ELSE receipt.reviewed_at END,
        CASE WHEN may_retire THEN NULL ELSE receipt.reviewed_by_id END,
        CASE WHEN may_retire THEN NULL ELSE receipt.review_rationale_ciphertext END,
        CASE WHEN may_retire THEN '-infinity'::timestamptz ELSE CURRENT_TIMESTAMP + interval '1 day' END
      FROM fn_copyright_receipt_review_retirement_eligible(receipt.id) AS may_retire
    )
    WHERE receipt.id = ANY(${ids}::uuid[])
    RETURNING receipt.id, receipt.review_decision IS NULL AS retired`)
  const retired = rows.filter(row => row.retired)
  for (const row of retired) changedReceipts.delete(row.id)
  if (changedReceipts.size) throw new Error('Copyright review changed without receipt retirement')
  return { scanned: candidates.length, retired: retired.length }
}
