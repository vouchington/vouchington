import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getTestPostgresBackendProcessId as readBackendProcessId } from 'vouchington-tooling/postgres-test-faults'

/** Returns the PostgreSQL backend PID serving `query`'s current connection. */
export function getTestPostgresBackendProcessId(query: QueryExecutor): Promise<number> {
  return readBackendProcessId(async ({ text }) => query(sql``.append(text)))
}
