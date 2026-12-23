import type { QueryExecutor } from '@data-stores/psql/types'

/** Names the tables a serializable transaction has predicate-locked, directly or through an index. */
export async function readOwnPredicateLockedTables(query: QueryExecutor): Promise<string[]> {
  const { rows } = await query<{ table_name: string }>(`
    /* readOwnPredicateLockedTables */
    SELECT DISTINCT COALESCE(index.indrelid, lock.relation)::regclass::text AS table_name
    FROM pg_locks lock
    LEFT JOIN pg_index index ON index.indexrelid = lock.relation
    WHERE lock.pid = pg_backend_pid() AND lock.mode = 'SIReadLock'
  `)
  return rows.map(row => row.table_name)
}
