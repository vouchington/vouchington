import {
  assertWhitelistedSqlIdentifier,
  beginTransaction,
  type OwnedTransaction,
} from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { PageResult } from './classifier-sweep-types.mts'

const SWEEP_TABLES = {
  runs: 'classifier_runs',
  calls: 'classifier_decision_calls',
  batches: 'classifier_decision_batches',
  identities: 'classifier_run_identities',
  requests: 'classifier_run_requests',
} as const

export type Sweep = keyof typeof SWEEP_TABLES

export async function sweepClassifierPage(
  sweep: Sweep,
  cutoffId: string,
  lowerBoundId: string,
  batchSize: number,
  deletePage: (query: OwnedTransaction, ids: readonly string[]) => Promise<number>,
  recordIds?: readonly string[],
): Promise<PageResult> {
  const table = assertWhitelistedSqlIdentifier(
    SWEEP_TABLES[sweep],
    new Set(Object.values(SWEEP_TABLES)),
    'Classifier retention table',
  )
  await using query = await beginTransaction()
  await query(sql`/* ensureClassifierRetentionCursor */
    INSERT INTO classifier_retention_cursors (sweep) VALUES (${sweep}) ON CONFLICT DO NOTHING`)
  const { rows: progress } = await query<{
    cursor_id: string | null
    sweep_end_key: string | null
  }>(sql`
    /* readClassifierRetentionCursor */
    SELECT cursor_id, sweep_end_key FROM classifier_retention_cursors
    WHERE sweep = ${sweep}
  `)
  const storedCursor = progress[0]!.cursor_id
  const storedEnd = progress[0]!.sweep_end_key
  const resumesScopedSweep =
    recordIds === undefined || (storedCursor !== null && recordIds.includes(storedCursor))
  const sweepEnd =
    resumesScopedSweep && storedEnd !== null && storedEnd >= lowerBoundId && storedEnd <= cutoffId
      ? storedEnd
      : cutoffId
  const cursor =
    resumesScopedSweep &&
    storedCursor !== null &&
    storedCursor >= lowerBoundId &&
    storedCursor < sweepEnd
      ? storedCursor
      : null
  const statement = sql`/* listClassifierRetentionPage */ SELECT id FROM `
    .append(table)
    .append(sql` WHERE id >= ${lowerBoundId} AND id < ${sweepEnd}`)
  if (recordIds !== undefined) statement.append(sql` AND id = ANY(${[...recordIds]}::uuid[])`)
  if (cursor !== null) statement.append(sql` AND id > ${cursor}`)
  statement.append(sql` ORDER BY id LIMIT ${batchSize + 1}`)
  const { rows } = await query<{ id: string }>(statement)
  const page = rows.slice(0, batchSize)
  const deleted =
    page.length > 0
      ? await deletePage(
          query,
          page.map(row => row.id),
        )
      : 0
  const hasMore = rows.length > batchSize
  await query(sql`/* checkpointClassifierRetentionCursor */
    UPDATE classifier_retention_cursors
    SET cursor_id = ${hasMore ? page.at(-1)!.id : null},
      sweep_end_key = ${hasMore ? sweepEnd : null}
    WHERE sweep = ${sweep}
  `)
  await query.commit()
  return { scanned: page.length, deleted, hasMore }
}
