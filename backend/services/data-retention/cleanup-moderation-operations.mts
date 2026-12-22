import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { getRetentionCutoffDate, normalizeRetentionDays } from './cleanup-options.mts'
import { DEFAULT_BATCH_SIZE } from './cleanup-batches.mts'
import { assertPositiveInteger, normalizePositiveInteger } from './normalize-positive-integer.mts'

const operations = [
  {
    table: 'moderation_queue_claims',
    activity: 'claimed_at',
    cursors: 'moderation_queue_claim_cleanup_cursors',
    column: 'cursor_claim_id',
  },
  {
    table: 'moderation_media_reveals',
    activity: 'revealed_at',
    cursors: 'moderation_media_reveal_cleanup_cursors',
    column: 'cursor_reveal_id',
  },
] as const
type ModerationOperation = (typeof operations)[number]['table']

type CleanupOptions = {
  retentionDays?: number
  batchSize?: number
  maxBatches: number
  lowerBoundDate?: Date
  now?: Date
}

type CleanupResult = {
  deleted: number
  hasMore: boolean
  cursorId: string | null
}

export function cleanupOldModerationQueueClaims(options: CleanupOptions): Promise<CleanupResult> {
  return cleanupModerationOperation('moderation_queue_claims', options)
}

export function cleanupOldModerationMediaReveals(options: CleanupOptions): Promise<CleanupResult> {
  return cleanupModerationOperation('moderation_media_reveals', options)
}

async function cleanupModerationOperation(
  operation: ModerationOperation,
  options: CleanupOptions,
): Promise<CleanupResult> {
  const retentionDays = normalizeRetentionDays(
    options.retentionDays,
    operation === 'moderation_queue_claims' ? 1 : 7,
  )
  const requestedCutoffDate = getRetentionCutoffDate(retentionDays, options.now)
  const lowerBoundId = options.lowerBoundDate
    ? getMinUuidv7ForDate(options.lowerBoundDate)
    : undefined
  const batchSize = normalizePositiveInteger(options.batchSize, DEFAULT_BATCH_SIZE, 'batchSize')
  const maxBatches = assertPositiveInteger(options.maxBatches, 'maxBatches')
  let deleted = 0
  let hasMore = false
  let cursorId: string | null = null
  /* oxlint-disable no-await-in-loop -- each committed page advances the durable cursor before the next page. */
  for (let batch = 0; batch < maxBatches; batch += 1) {
    // no-mistakes-disable-next-line query-reached-per-item: each capped page commits deletion and cursor before the next keyset page.
    const result = await deleteModerationOperationBatch(
      operation,
      requestedCutoffDate,
      batchSize,
      lowerBoundId,
    )
    deleted += result.deleted
    hasMore = result.hasMore
    cursorId = result.cursorId
    if (!hasMore) break
  }
  /* oxlint-enable no-await-in-loop */
  return { deleted, hasMore, cursorId }
}

async function deleteModerationOperationBatch(
  operation: ModerationOperation,
  requestedCutoffDate: Date,
  batchSize: number,
  lowerBoundId?: string,
): Promise<CleanupResult> {
  const plan = operations.find(candidate => candidate.table === operation)
  if (!plan) throw new Error(`Unknown moderation operation: ${operation}`)
  await using query = await beginTransaction()
  await query(
    `/* ensureModerationOperationCleanupCursor */
     INSERT INTO ${plan.cursors} (is_singleton) VALUES (TRUE) ON CONFLICT DO NOTHING`,
  )
  const { rows: cursorRows } = await query<{
    cursor_id: string | null
    sweep_cutoff_at: Date | null
  }>(
    `/* readModerationOperationCleanupCursor */
     SELECT ${plan.column} AS cursor_id, sweep_cutoff_at FROM ${plan.cursors}
     WHERE is_singleton`,
  )
  const cursorId = cursorRows[0]?.cursor_id ?? null
  const cutoffDate = cursorRows[0]?.sweep_cutoff_at ?? requestedCutoffDate
  const cutoffId = getMinUuidv7ForDate(cutoffDate)
  const candidates = await listCandidates(
    query,
    operation,
    cutoffId,
    batchSize,
    cursorId,
    lowerBoundId,
  )
  const page = candidates.slice(0, batchSize)
  const pageIds = page.map(row => row.id)
  // A claim can be renewed on its original id; a reveal may carry a later revealed_at.
  // Recheck the mutable activity time in the DELETE.
  const { rowCount } = await query(
    `/* deleteOldModerationOperationPage */
     DELETE FROM ${plan.table}
     WHERE id = ANY($1::uuid[]) AND ${plan.activity} < $2::timestamptz`,
    [pageIds, cutoffDate],
  )
  const hasMore = candidates.length > batchSize
  const nextCursorId = hasMore ? page.at(-1)!.id : null
  await query(
    `/* checkpointModerationOperationCleanup */
     UPDATE ${plan.cursors}
     SET ${plan.column} = $1::uuid, sweep_cutoff_at = $2::timestamptz
     WHERE is_singleton`,
    [nextCursorId, hasMore ? cutoffDate : null],
  )
  await query.commit()
  return { deleted: rowCount ?? 0, hasMore, cursorId: nextCursorId }
}

async function listCandidates(
  query: TransactionQuery,
  table: 'moderation_queue_claims' | 'moderation_media_reveals',
  cutoffId: string,
  batchSize: number,
  cursorId?: string | null,
  lowerBoundId?: string,
): Promise<{ id: string }[]> {
  const parameters: (string | number)[] = [cutoffId]
  if (cursorId) parameters.push(cursorId)
  if (lowerBoundId) parameters.push(lowerBoundId)
  parameters.push(batchSize + 1)
  const { rows } = await query<{ id: string }>(
    cursorId
      ? lowerBoundId
        ? `/* listModerationOperationCleanupCandidates */
     SELECT id FROM ${table} WHERE id < $1::uuid AND id > $2::uuid AND id >= $3::uuid
     ORDER BY id LIMIT $4`
        : `/* listModerationOperationCleanupCandidates */
     SELECT id FROM ${table} WHERE id < $1::uuid AND id > $2::uuid
     ORDER BY id LIMIT $3`
      : lowerBoundId
        ? `/* listModerationOperationCleanupCandidates */
     SELECT id FROM ${table} WHERE id < $1::uuid AND id >= $2::uuid
     ORDER BY id LIMIT $3`
        : `/* listModerationOperationCleanupCandidates */
     SELECT id FROM ${table} WHERE id < $1::uuid
     ORDER BY id LIMIT $2`,
    parameters,
  )
  return rows
}
