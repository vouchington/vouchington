import { write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type GooglePlayRecoveryCursor = {
  previousCursor: string | null
  previousUpperBound: string | null
  sweepUpperBound: string | null
}

export type GooglePlayRecoveryPage<T> = GooglePlayRecoveryCursor & {
  items: T[]
  nextCursor: string | null
  completesSweep: boolean
}

export async function beginGooglePlayRecoverySweep(options: {
  query?: QueryExecutor
  cursorId: 'active_sources' | 'notifications' | 'acknowledgements'
  findUpperBound: () => Promise<string | null>
}): Promise<GooglePlayRecoveryCursor> {
  const query = options.query ?? write
  await query(sql`/* ensureGooglePlayRecoveryCursor */
    INSERT INTO membership_google_play_recovery_cursors (recovery_sweep)
    VALUES (${options.cursorId}) ON CONFLICT DO NOTHING`)
  const { rows } = await query<{
    cursor_evidence_id: string | null
    sweep_upper_bound_evidence_id: string | null
  }>(sql`/* beginGooglePlayRecoverySweep */
    SELECT cursor_evidence_id, sweep_upper_bound_evidence_id
    FROM membership_google_play_recovery_cursors WHERE recovery_sweep = ${options.cursorId}`)
  const previousCursor = rows[0]?.cursor_evidence_id ?? null
  const previousUpperBound = rows[0]?.sweep_upper_bound_evidence_id ?? null
  return {
    previousCursor,
    previousUpperBound,
    sweepUpperBound: previousUpperBound ?? (await options.findUpperBound()),
  }
}

export function pageGooglePlayRecoveryItems<T extends { id: string }>(
  cursor: GooglePlayRecoveryCursor,
  rows: T[],
  batchSize: number,
): GooglePlayRecoveryPage<T> {
  const items = rows.slice(0, batchSize)
  return {
    ...cursor,
    items,
    nextCursor: items.at(-1)?.id ?? null,
    completesSweep: rows.length <= batchSize,
  }
}

export async function advanceGooglePlayRecoverySweep(options: {
  query?: QueryExecutor
  cursorId: 'active_sources' | 'notifications' | 'acknowledgements'
  previousCursor: string | null
  previousUpperBound: string | null
  nextCursor: string | null
  completesSweep: boolean
  sweepUpperBound: string | null
}): Promise<boolean> {
  if (!options.sweepUpperBound || (!options.nextCursor && !options.completesSweep)) return false
  const lastEvidenceId = options.completesSweep ? null : options.nextCursor
  const sweepUpperBoundId = options.completesSweep ? null : options.sweepUpperBound
  const query = options.query ?? write
  const { rowCount } = await query(sql`/* advanceGooglePlayRecoverySweep */
    INSERT INTO membership_google_play_recovery_cursors (
      recovery_sweep, cursor_evidence_id, sweep_upper_bound_evidence_id
    ) VALUES (${options.cursorId}, ${lastEvidenceId}::UUID, ${sweepUpperBoundId}::UUID)
    ON CONFLICT (recovery_sweep) DO UPDATE
      SET cursor_evidence_id = EXCLUDED.cursor_evidence_id,
        sweep_upper_bound_evidence_id = EXCLUDED.sweep_upper_bound_evidence_id
      WHERE membership_google_play_recovery_cursors.cursor_evidence_id
          IS NOT DISTINCT FROM ${options.previousCursor}::UUID
        AND membership_google_play_recovery_cursors.sweep_upper_bound_evidence_id
          IS NOT DISTINCT FROM ${options.previousUpperBound}::UUID`)
  return rowCount === 1
}
