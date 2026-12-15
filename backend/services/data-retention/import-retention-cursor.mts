export type ImportFamily = 'admin' | 'rss'
export type Phase = 'discoveries' | 'rows' | 'batch'

type ImportRetentionPosition = {
  batchId: string
  phase: Phase
  rowId: string | null
  discoveryUrlId: string | null
}
export type ImportRetentionResult = {
  deleted: number
  hasMore: boolean
  continuation: ImportRetentionPosition | null
}
export type ImportRetentionOptions = {
  batchSize?: number
  maxBatches: number
  retentionDays?: number
  now?: Date
  lowerBoundDate?: Date
}

export type Cursor = {
  admin_batch_id: string | null
  rss_batch_id: string | null
  phase: Phase
  cursor_row_id: string | null
  cursor_discovery_url_id: string | null
}

export function importRetentionPosition(batchId: string, cursor: Cursor): ImportRetentionPosition {
  return {
    batchId,
    phase: cursor.phase,
    rowId: cursor.cursor_row_id,
    discoveryUrlId: cursor.cursor_discovery_url_id,
  }
}

export function resetImportRetentionCursor(family: ImportFamily, cursor: Cursor): Cursor {
  return {
    ...cursor,
    phase: family === 'rss' ? 'discoveries' : 'rows',
    cursor_row_id: null,
    cursor_discovery_url_id: null,
  }
}
