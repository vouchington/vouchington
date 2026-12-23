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

/** Names the tables the current transaction has inserted into, updated or deleted from. */
export async function readOwnWrittenTables(query: QueryExecutor): Promise<string[]> {
  const { rows } = await query<{ table_name: string }>(`
    /* readOwnWrittenTables */
    SELECT lock.relation::regclass::text AS table_name
    FROM pg_locks lock
    JOIN pg_class class ON class.oid = lock.relation AND class.relkind IN ('r', 'p')
    WHERE lock.pid = pg_backend_pid() AND lock.mode = 'RowExclusiveLock'
  `)
  return rows.map(row => row.table_name)
}
