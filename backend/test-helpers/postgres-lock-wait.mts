import { write, type QueryExecutor } from '@data-stores/psql'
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

/** Include writers queued behind the first waiter on the fixture row. */
export async function waitForBlockedTestWriters(
  holder: QueryExecutor,
  marker: string,
  count: number,
  signal?: AbortSignal,
) {
  const holderPid = await getTestPostgresBackendProcessId(holder)
  let blockers = [holderPid]
  const deadline = performance.now() + 2500
  while (performance.now() < deadline) {
    const waiting = await write<{ pid: number }>(
      `/* waitForBlockedTestWriters */
       SELECT pid FROM pg_stat_activity
       WHERE strpos(query, $3) > 0 AND wait_event_type = 'Lock' AND pg_blocking_pids(pid) && $1::int[]
       LIMIT $2`,
      [blockers, count, marker],
    )
    signal?.throwIfAborted()
    if (waiting.rows.length === count) return
    blockers = [holderPid, ...waiting.rows.map(row => row.pid)]
  }
  throw new Error(`Expected ${count} writers to queue behind the fixture`)
}
