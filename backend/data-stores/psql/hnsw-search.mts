import sql, { type SQLStatement } from 'sql-template-strings'
import { primaryReadScope } from './primary-read-scope.mts'
import { query, read, readPool, write, writePool } from './runtime.mts'
import { beginTransaction } from './setup.mts'
import type { QueryExecutor, TransactionQuery } from './types.mts'

export type HnswSearchSettings = {
  readonly 'hnsw.iterative_scan': 'relaxed_order' | 'strict_order' | 'off'
  readonly 'hnsw.ef_search': string
  readonly 'hnsw.max_scan_tuples': string
}

/**
 * `relaxed_order`, not `strict_order`: strict mode silently drops any row that a resumed scan
 * finds nearer than the last row it already emitted, so a selective filter could return an empty
 * or incomplete window (#1751). The outer query re-sorts the bounded nearest-neighbour prefix, so
 * scan order within the prefix never reaches a caller.
 */
export const HNSW_SEARCH_BASE_SETTINGS = {
  'hnsw.iterative_scan': 'relaxed_order',
  'hnsw.max_scan_tuples': '20000',
} as const

/**
 * Default `hnsw.ef_search = '40'` for bounded semantic prefixes on 25k-40k row corpora (RSS feed
 * items, topics): with `iterative_scan = relaxed_order` and `max_scan_tuples = 20000`, pgvector
 * resumes graph traversal past the initial 40-entry list to fill `LIMIT k` while keeping pgvector's
 * HNSW cost estimate below a parallel sequential scan in both custom and generic plans.
 */
export const HNSW_SEARCH_DEFAULT_SETTINGS = {
  ...HNSW_SEARCH_BASE_SETTINGS,
  'hnsw.ef_search': '40',
} as const satisfies HnswSearchSettings

function isTransactionQuery(executor: QueryExecutor): executor is TransactionQuery {
  return 'client' in executor
}

function resolveHnswPool(executor: QueryExecutor) {
  if (executor === write || executor === query) return writePool
  if (executor === read) return primaryReadScope.getStore() ? writePool : readPool
  throw new Error(
    'readWithHnswSettings requires read, write, query, or a TransactionQuery with client',
  )
}

async function runHnswSearchInTransaction<Row extends object>(
  transaction: TransactionQuery,
  statement: SQLStatement,
  settings: HnswSearchSettings,
) {
  await transaction(sql`/* readWithHnswSettings */
    SELECT set_config('hnsw.iterative_scan', ${settings['hnsw.iterative_scan']}, true),
           set_config('hnsw.ef_search', ${settings['hnsw.ef_search']}, true),
           set_config('hnsw.max_scan_tuples', ${settings['hnsw.max_scan_tuples']}, true),
           set_config('plan_cache_mode', 'force_custom_plan', true)`)
  return transaction<Row>(statement)
}

async function restoreHnswSavepoint(executor: TransactionQuery): Promise<void> {
  await executor(sql`/* readWithHnswSettingsRestore */ ROLLBACK TO SAVEPOINT hnsw_search_settings`)
  await executor(sql`/* readWithHnswSettingsRelease */ RELEASE SAVEPOINT hnsw_search_settings`)
}

/**
 * Runs an HNSW search query with transaction-local `set_config` parameters and
 * `plan_cache_mode = 'force_custom_plan'`.
 *
 * When given an active `TransactionQuery`, executes directly on the caller's connection and
 * transaction inside a read-only `SAVEPOINT` rolled back on exit so `plan_cache_mode` and the
 * `hnsw.*` settings do not persist to later queries in the caller's transaction. When given
 * pool-level `read` (default), `write`, or `query`, opens a short-lived transaction on the
 * corresponding pool (`readPool`, or `writePool` for `write`, `query`, or an active
 * `withPrimaryReads` scope) so the `set_config` parameters stay transaction-local.
 */
export async function readWithHnswSettings<Row extends object = Record<string, unknown>>(
  statement: SQLStatement,
  settings: HnswSearchSettings,
  executor: QueryExecutor = read,
) {
  if (isTransactionQuery(executor)) {
    await executor(sql`/* readWithHnswSettingsSavepoint */ SAVEPOINT hnsw_search_settings`)
    let result: Awaited<ReturnType<typeof runHnswSearchInTransaction<Row>>>
    try {
      result = await runHnswSearchInTransaction<Row>(executor, statement, settings)
    } catch (err) {
      try {
        await restoreHnswSavepoint(executor)
      } catch {
        // Preserve the original query error when savepoint rollback also fails.
      }
      throw err
    }
    await restoreHnswSavepoint(executor)
    return result
  }
  const client = resolveHnswPool(executor)
  await using transaction = await beginTransaction({ client })
  const result = await runHnswSearchInTransaction<Row>(transaction, statement, settings)
  await transaction.commit()
  return result
}
