import { read } from '@data-stores/psql'

/** PostgreSQL clock, so sweep cutoffs stay after rows this process just inserted. */
export async function readTestDatabaseTimestamp(): Promise<string> {
  const { rows } = await read<{ database_timestamp: string }>(
    `/* readTestDatabaseTimestamp */
     SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC',
       'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS database_timestamp`,
  )
  const timestamp = rows[0]?.database_timestamp
  if (!timestamp || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(timestamp)) {
    throw new Error('readTestDatabaseTimestamp: missing database timestamp')
  }
  return timestamp
}
