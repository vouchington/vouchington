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
