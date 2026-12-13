import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Returns the PostgreSQL backend PID serving the current connection. */
export async function getTestPostgresBackendProcessId(query: QueryExecutor): Promise<number> {
  const { rows } = await query<{ process_id: number }>(
    sql`/* getTestPostgresBackendProcessId */ SELECT pg_backend_pid()::integer AS process_id`,
  )
  const processId = rows[0]?.process_id
  if (processId === undefined) throw new Error('PostgreSQL did not return a backend process ID')
  return processId
}
