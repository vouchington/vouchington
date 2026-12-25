import { isLockNotAvailable } from '@vouchington/postgres'
import { runWithTransaction } from './run-with-transaction.mts'
import type { TransactionQuery } from './types.mts'

/** A busy page rolls back as a unit. Leave it to the next scheduled run. */
export async function runCleanupPage<Result>(
  operation: (query: TransactionQuery) => Promise<Result>,
  borrowed?: TransactionQuery,
): Promise<Result | undefined> {
  try {
    return await runWithTransaction(borrowed, async query => {
      await query(`/* runCleanupPage:lockBudget */ SET LOCAL lock_timeout = '1000ms'`)
      return operation(query)
    })
  } catch (err) {
    // Only the owner can roll back an aborted transaction, including an EXPLAIN capture.
    if (!borrowed && isLockNotAvailable(err)) return undefined
    throw err
  }
}
