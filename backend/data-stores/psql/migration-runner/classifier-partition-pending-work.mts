import type { QueryExecutor } from '../types.mts'

/** An unfinished reservation can resume, including one currently marked superseded. */
export async function assertNoPendingClassifierWork(
  query: QueryExecutor,
  fromId: string,
  toId: string,
): Promise<void> {
  const runs = await query(
    `/* assertNoPendingClassifierWork:runs */
      SELECT 1 FROM classifier_runs
      WHERE decision_batch_id IS NOT NULL
        AND decision_batch_id >= $1::uuid AND decision_batch_id < $2::uuid
        AND completed_at IS NULL AND terminal_failed_at IS NULL
      LIMIT 1`,
    [fromId, toId],
  )
  if (runs.rows.length > 0) throw new Error('Classifier result range has pending runs')
}
