import { psql } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 } from 'uuid'

/**
 * Seeds a released hold relative to the sweep transaction's own CURRENT_TIMESTAMP so boundary
 * tests check exact equality (released_at = cutoff) and 1 microsecond inside the retention window.
 * Vitest runs tests within a file sequentially by default. Files running in parallel use
 * separate workers, and `finally` restores `psql.beginBoundedTransaction` before the worker
 * can reuse the module. Do not use this helper with concurrent tests.
 */
export async function withTransactionCutoffHold<T>(
  input: { receiptId: string; staffId: string; offsetMicros: number },
  run: () => Promise<T>,
): Promise<T> {
  const begin = psql.beginBoundedTransaction
  let seeded = false
  psql.beginBoundedTransaction = async options => {
    const transaction = await begin(options)
    if (!seeded) {
      seeded = true
      await transaction(sql`/* seedTransactionCutoffCopyrightReceiptHold */
        INSERT INTO copyright_email_receipt_preservation_holds
          (id, copyright_notice_email_intake_receipt_id, kind, placed_by_id, released_at, released_by_id)
        VALUES (${v7({ msecs: Date.UTC(2015, 0, 1) })}, ${input.receiptId}, 'court_request', ${input.staffId},
          (CURRENT_TIMESTAMP AT TIME ZONE 'UTC' - make_interval(years => 6)) AT TIME ZONE 'UTC'
            + (${input.offsetMicros} * interval '1 microsecond'),
          ${input.staffId})`)
    }
    return transaction
  }
  try {
    return await run()
  } finally {
    psql.beginBoundedTransaction = begin
  }
}
