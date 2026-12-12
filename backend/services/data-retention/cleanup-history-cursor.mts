import type { TransactionQuery } from '@data-stores/psql'
import type { HistoryKind } from './cleanup-histories-candidates.mts'

export type HistoryCursor = { cursorId: string | null; releasedAt: string | null }

export type HistoryCheckpoint = {
  cursor_id: string | null
  cursor_released_at: string | null
  sweep_cutoff_id: string | null
  is_sweep_complete: boolean
  sweep_reference_month_on: string | null
}

export type HistoryCandidatePage = HistoryCursor & {
  query: TransactionQuery
  kind: HistoryKind
  cutoffId: string
  lowerBoundId: string | null
  upperBoundId: string | null
  limit: number
}

export type HistoryCleanupOptions = {
  kinds?: readonly HistoryKind[]
  batchSize?: number
  maxBatches: number
  now?: Date
  /** Isolates a test's synthetic UUIDv7 range without changing the production checkpoint. */
  lowerBoundDate?: Date
  upperBoundDate?: Date
  /** Exercises the durable cursor inside a synthetic, owned range. */
  persistentCursorForTest?: boolean
}
