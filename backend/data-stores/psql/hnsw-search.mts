import sql, { type SQLStatement } from 'sql-template-strings'
import { readPool, writePool } from './runtime.mts'
import { beginTransaction } from './setup.mts'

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

/**
 * Runs an HNSW search query in a transaction with transaction-local `set_config` parameters and
 * `plan_cache_mode = 'force_custom_plan'`. Defaults to the read replica; pass `{ readOnly: false }`
 * for read-after-write callers.
 */
export async function readWithHnswSettings<Row extends object = Record<string, unknown>>(
  query: SQLStatement,
  settings: HnswSearchSettings,
  options: { readOnly?: boolean } = {},
) {
  const client = options.readOnly === false ? writePool : readPool
  await using transaction = await beginTransaction({ client })
  await transaction(sql`/* readWithHnswSettings */
    SELECT set_config('hnsw.iterative_scan', ${settings['hnsw.iterative_scan']}, true),
           set_config('hnsw.ef_search', ${settings['hnsw.ef_search']}, true),
           set_config('hnsw.max_scan_tuples', ${settings['hnsw.max_scan_tuples']}, true),
           set_config('plan_cache_mode', 'force_custom_plan', true)`)
  const result = await transaction<Row>(query)
  await transaction.commit()
  return result
}
