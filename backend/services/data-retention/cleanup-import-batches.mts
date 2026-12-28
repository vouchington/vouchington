import { deleteImportDiscoveryPage } from './cleanup-import-discoveries.mts'
import { beginTransaction } from '@data-stores/psql'
import {
  importRetentionPosition,
  resetImportRetentionCursor,
  type Cursor,
  type ImportFamily,
  type ImportRetentionOptions,
  type ImportRetentionResult,
} from './import-retention-cursor.mts'
import { getRetentionCutoffDate, normalizeRetentionDays } from './cleanup-options.mts'
import { DATA_RETENTION_MAX_VALUES } from './config.mts'
import { runPersistedRetentionPages } from './run-persisted-pages.mts'
const MIN_UUIDV7 = '00000000-0000-7000-8000-000000000000'

function batchTable(family: ImportFamily) {
  return family === 'admin' ? 'admin_import_batches' : 'user_rss_feed_import_batches'
}

function rowTable(family: ImportFamily) {
  return family === 'admin' ? 'admin_import_rows' : 'user_rss_feed_import_rows'
}

export function selectCompletedImportBatch(family: ImportFamily) {
  return `/* selectCompletedImportRetentionBatch */
  SELECT id FROM ${batchTable(family)}
  WHERE completed_at IS NOT NULL AND completed_at < $1
    AND completed_at >= $2
  -- lock-reason: prevents: an import batch cascade or cursor SET NULL midway through the capped child drain; writer: account purge and import batch cleanup.
  ORDER BY completed_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`
}

export function selectImportRowPage(family: ImportFamily) {
  return `/* selectImportRowRetentionPage */
  SELECT id FROM ${rowTable(family)} WHERE batch_id = $1
    AND id > $2::uuid
  ORDER BY id LIMIT $3`
}

/** Each pass commits at most one child page or one empty parent, together with its cursor. */
export async function cleanupCompletedImportBatches(
  family: ImportFamily,
  options: ImportRetentionOptions,
): Promise<ImportRetentionResult> {
  const cutoff = getRetentionCutoffDate(
    normalizeRetentionDays(options.retentionDays, 90),
    options.now,
  )
  // no-mistakes-disable-next-line query-reached-per-item: Each transaction commits one capped child page or retires an empty parent. The next page reads the committed phase and cursor.
  return runPersistedRetentionPages(
    options,
    batchSize => deleteCompletedImportPage(family, cutoff, batchSize, options.lowerBoundDate),
    {
      batchSize: DATA_RETENTION_MAX_VALUES.batch_size,
      maxBatches: DATA_RETENTION_MAX_VALUES.max_batches_per_run,
    },
  )
}

async function deleteCompletedImportPage(
  family: ImportFamily,
  cutoff: Date,
  batchSize: number,
  lowerBound?: Date,
): Promise<ImportRetentionResult> {
  await using query = await beginTransaction()
  await query(
    `/* ensureImportRetentionCursor */
     INSERT INTO import_retention_cursors (family, phase)
     VALUES ($1::import_retention_families, $2::import_retention_phases)
     ON CONFLICT (family) DO NOTHING`,
    [family, family === 'rss' ? 'discoveries' : 'rows'],
  )
  const { rows: cursorRows } = await query<Cursor>(
    `/* lockImportRetentionCursor */
     -- lock-reason: prevents: locking a stale batch before its cursor and deadlocking; writer: batch deletion clearing the cursor by FK.
     SELECT admin_batch_id, rss_batch_id, phase, cursor_row_id, cursor_discovery_url_id
     FROM import_retention_cursors WHERE family = $1::import_retention_families FOR UPDATE`,
    [family],
  )
  let cursor = cursorRows[0]!
  const cursorColumn = family === 'admin' ? 'admin_batch_id' : 'rss_batch_id'
  let batchId = cursor[cursorColumn]

  async function updateCursor(): Promise<void> {
    await query(
      `/* updateImportRetentionCursor */ UPDATE import_retention_cursors
         SET ${cursorColumn} = $2, phase = $3::import_retention_phases,
             cursor_row_id = $4, cursor_discovery_url_id = $5
         WHERE family = $1::import_retention_families`,
      [family, batchId, cursor.phase, cursor.cursor_row_id, cursor.cursor_discovery_url_id],
    )
  }

  if (batchId) {
    const { rows } = await query<{ id: string }>(
      `/* lockCurrentImportRetentionBatch */
       SELECT id FROM ${batchTable(family)} WHERE id = $1 AND completed_at < $2
         -- lock-reason: prevents: an import batch cascade or cursor SET NULL midway through the capped child drain; writer: account purge and import batch cleanup.
         AND completed_at >= $3 FOR UPDATE`,
      [batchId, cutoff, lowerBound ?? new Date(0)],
    )
    if (rows.length === 0) batchId = null
  }
  if (!batchId) {
    const { rows } = await query<{ id: string }>(selectCompletedImportBatch(family), [
      cutoff,
      lowerBound ?? new Date(0),
    ])
    batchId = rows[0]?.id ?? null
    if (!batchId) {
      await query.commit()
      return { deleted: 0, hasMore: false, continuation: null }
    }
    cursor = resetImportRetentionCursor(family, cursor)
    await updateCursor()
  }
  let deleted = 0
  if (cursor.phase === 'discoveries') {
    const discovery = await deleteImportDiscoveryPage(query, batchId, cursor, batchSize)
    deleted = discovery.deleted
    cursor = discovery.cursor
  } else if (cursor.phase === 'rows') {
    const { rows } = await query<{ id: string }>(selectImportRowPage(family), [
      batchId,
      cursor.cursor_row_id ?? MIN_UUIDV7,
      batchSize + 1,
    ])
    const page = rows.slice(0, batchSize)
    if (page.length > 0) {
      const { rowCount } = await query(
        `/* deleteImportRowRetentionPage */ DELETE FROM ${rowTable(family)}
         WHERE batch_id = $1 AND id = ANY($2::uuid[])`,
        [batchId, page.map(row => row.id)],
      )
      deleted = rowCount ?? 0
      cursor = { ...cursor, cursor_row_id: page.at(-1)!.id }
    }
    if (rows.length <= batchSize) {
      cursor = { ...cursor, phase: 'batch', cursor_row_id: null }
    }
  } else {
    const { rowCount } = await query(
      family === 'admin'
        ? `/* deleteCompletedImportBatch */ DELETE FROM admin_import_batches
       WHERE id = $1 AND completed_at < $2
         AND NOT EXISTS (SELECT 1 FROM admin_import_rows WHERE batch_id = $1 LIMIT 1)
         `
        : `/* deleteCompletedImportBatch */ DELETE FROM user_rss_feed_import_batches
       WHERE id = $1 AND completed_at < $2
         AND NOT EXISTS (SELECT 1 FROM user_rss_feed_import_rows WHERE batch_id = $1 LIMIT 1)
         AND NOT EXISTS (SELECT 1 FROM user_rss_feed_import_row_discoveries WHERE batch_id = $1 LIMIT 1)`,
      [batchId, cutoff],
    )
    deleted = rowCount ?? 0
    if (deleted > 0) batchId = null
    cursor = resetImportRetentionCursor(family, cursor)
  }
  await updateCursor()
  let hasMore = batchId !== null
  if (!hasMore) {
    const { rows } = await query(
      `/* nextCompletedImportRetentionBatch */
      SELECT id FROM ${batchTable(family)}
      WHERE completed_at IS NOT NULL AND completed_at < $1
        AND completed_at >= $2
      ORDER BY completed_at, id LIMIT 1`,
      [cutoff, lowerBound ?? new Date(0)],
    )
    hasMore = rows.length > 0
  }
  await query.commit()
  return {
    deleted,
    hasMore,
    continuation: batchId ? importRetentionPosition(batchId, cursor) : null,
  }
}
