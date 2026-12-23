import * as psql from '@data-stores/psql'
import type { TransactionBeginTarget } from '@vouchington/postgres/testing'
import type { QueryExecutor } from '@data-stores/psql'
import {
  interceptPostgresTransactionQueriesForTest as interceptTargetTransactionQueries,
  interceptPostgresTransactionsForTest as interceptTargetTransactions,
} from '@vouchington/postgres-testing/faults'

/**
 * Run `intercept` before every statement of a default-pool `beginTransaction()` transaction that
 * `matches`, then run the statement for real. Throwing from `intercept` fails that statement
 * through the real transaction; awaiting a competing real write in it reproduces a race. The
 * caller owns once-only logic and ownership scoping (match owned ids in `values`). Returns the
 * restore.
 */
export function interceptPostgresTransactionQueriesForTest(
  matches: (statement: string, values: readonly unknown[]) => boolean,
  intercept: () => Promise<void>,
): () => void {
  return interceptTargetTransactionQueries(psql as unknown as TransactionBeginTarget, matches, () =>
    intercept(),
  )
}

/**
 * Run `beforeCommit` inside the next default-pool `beginTransaction()` transaction, after its last
 * statement and before it commits. Throwing from it rolls the transaction back. Returns the
 * restore.
 */
export function runBeforeNextPostgresCommitForTest(
  beforeCommit: (transaction: QueryExecutor) => Promise<void>,
): () => void {
  return interceptTargetTransactions(
    psql as unknown as TransactionBeginTarget,
    transaction => {
      const commit = transaction.commit
      transaction.commit = async () => {
        await beforeCommit(transaction as unknown as QueryExecutor)
        await Reflect.apply(commit, transaction, [])
      }
      return transaction
    },
    true,
  )
}
