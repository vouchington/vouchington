import type { HistoryKind } from './cleanup-histories-candidates.mts'

export type HistoryCheckpoint = {
  cursor_id: string | null
  cursor_released_at: string | null
  sweep_cutoff_id: string | null
  is_sweep_complete: boolean
  sweep_reference_month_on: string | null
}

export type HistoryCleanupOptions = {
  kinds?: readonly HistoryKind[]
  batchSize?: number
  maxBatches: number
  maxLockRetries?: number
  now?: Date
  /** Isolates a test's synthetic UUIDv7 range without changing the production checkpoint. */
  lowerBoundDate?: Date
  upperBoundDate?: Date
  /** Exercises the durable cursor inside a synthetic, owned range. */
  persistentCursorForTest?: boolean
}

export type ResolvedHistoryCheckpointState =
  | { skip: true }
  | {
      skip: false
      cursorId: string | null
      releasedAt: string | null
      sweepMonth: string | null
      sweepCutoffId: string
    }

/** Resolves the next cursor and cutoff window from a persisted checkpoint row. */
export function resolveHistoryCheckpointState(
  checkpoint: HistoryCheckpoint,
  sweepCutoffId: string,
  referenceMonth: string | null,
): ResolvedHistoryCheckpointState {
  const { is_sweep_complete: sweepComplete, sweep_reference_month_on: month } = checkpoint
  if (referenceMonth !== null && sweepComplete && month === referenceMonth) return { skip: true }
  const priorCutoffId = checkpoint.sweep_cutoff_id
  return {
    skip: false,
    cursorId: checkpoint.cursor_id,
    releasedAt: checkpoint.cursor_released_at,
    sweepMonth: !sweepComplete && month ? month : referenceMonth,
    sweepCutoffId:
      priorCutoffId &&
      (!sweepComplete || (referenceMonth === null && priorCutoffId > sweepCutoffId))
        ? priorCutoffId
        : sweepCutoffId,
  }
}
