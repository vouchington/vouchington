import type pg from 'pg'
import type { SQLStatement } from 'sql-template-strings'
import { beginTransaction } from './setup.mts'
import type { QueryExecutor, TransactionQuery } from './types.mts'

export type SettingsSavepoint = {
  readonly open: SQLStatement
  readonly rollback: SQLStatement
  readonly release: SQLStatement
}

export function isTransactionQuery(executor: QueryExecutor): executor is TransactionQuery {
  return 'client' in executor
}

/**
 * Runs `run` in a short transaction on `pool`, so the `set_config(..., true)` values it applies end
 * with the transaction.
 */
export async function runInSettingsTransaction<Result>(
  pool: pg.Pool,
  run: (transaction: TransactionQuery) => Promise<Result>,
): Promise<Result> {
  await using transaction = await beginTransaction({ client: pool })
  const result = await run(transaction)
  await transaction.commit()
  return result
}

/**
 * Runs `run` on the caller's open transaction inside a savepoint that is always rolled back, so the
 * settings it applies do not reach the caller's later queries. Only for reads: the rollback also
 * undoes any write `run` makes.
 */
export async function runInSettingsSavepoint<Result>(
  transaction: TransactionQuery,
  savepoint: SettingsSavepoint,
  run: () => Promise<Result>,
): Promise<Result> {
  const restore = async () => {
    await transaction(savepoint.rollback)
    await transaction(savepoint.release)
  }
  await transaction(savepoint.open)
  let result: Result
  try {
    result = await run()
  } catch (err) {
    try {
      await restore()
    } catch {
      // Preserve the original query error when savepoint rollback also fails.
    }
    throw err
  }
  await restore()
  return result
}
