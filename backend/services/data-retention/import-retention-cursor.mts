import type { TransactionQuery } from '@data-stores/psql'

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
export async function updateCursor(
  query: TransactionQuery,
  family: ImportFamily,
  batchColumn: 'admin_batch_id' | 'rss_batch_id',
  batchId: string | null,
  cursor: Cursor,
): Promise<void> {
  await query(
    batchColumn === 'admin_batch_id'
      ? `/* updateImportRetentionCursor */ UPDATE import_retention_cursors
     SET admin_batch_id = $2, phase = $3::import_retention_phases,
         cursor_row_id = $4, cursor_discovery_url_id = $5
     WHERE family = $1::import_retention_families`
      : `/* updateImportRetentionCursor */ UPDATE import_retention_cursors
     SET rss_batch_id = $2, phase = $3::import_retention_phases,
         cursor_row_id = $4, cursor_discovery_url_id = $5
     WHERE family = $1::import_retention_families`,
    [family, batchId, cursor.phase, cursor.cursor_row_id, cursor.cursor_discovery_url_id],
  )
}
