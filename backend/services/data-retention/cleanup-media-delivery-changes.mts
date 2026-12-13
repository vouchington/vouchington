import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { getRetentionCutoffDate, normalizeRetentionDays } from './cleanup-options.mts'
import { deleteMediaDeliveryChangePage } from './delete-media-delivery-change-page.mts'
import { runKeysetRetentionPage } from './run-keyset-retention-page.mts'
import { runPersistedRetentionPages, type PersistedPage } from './run-persisted-pages.mts'

type Options = {
  retentionDays?: number
  batchSize?: number
  maxBatches: number
  now?: Date
  lowerBoundDate?: Date
  query?: TransactionQuery
  changeIds?: readonly string[]
}

type Progress = {
  version: string
  cursor_change_id: string | null
  sweep_upper_bound_change_id: string | null
}

/** A static-eligible id page bounds reads even if holds preserve every candidate. */
export async function cleanupOldMediaDeliveryChanges(
  options: Options,
): Promise<PersistedPage<string>> {
  const cutoff = getRetentionCutoffDate(
    normalizeRetentionDays(options.retentionDays, 90),
    options.now,
  )
  if (options.lowerBoundDate && options.lowerBoundDate >= cutoff) {
    return { deleted: 0, hasMore: false, continuation: null }
  }
  // no-mistakes-disable-next-line query-reached-per-item: Each page attempts one guarded checkpoint. The next page reads the winning cursor within the fixed sweep window.
  return runPersistedRetentionPages(options, batchSize =>
    deleteMediaDeliveryChangeSweepPage(getMinUuidv7ForDate(cutoff), cutoff, batchSize, options),
  )
}

async function deleteMediaDeliveryChangeSweepPage(
  cutoffId: string,
  cutoff: Date,
  batchSize: number,
  options: Options,
): Promise<PersistedPage<string>> {
  return runKeysetRetentionPage({
    query: options.query,
    batchSize,
    readProgress: async query => {
      await query(`/* ensureMediaDeliveryChangeRetentionCursor */
        INSERT INTO media_delivery_change_retention_cursors (is_singleton)
        VALUES (TRUE) ON CONFLICT DO NOTHING`)
      return (
        await query<Progress>(`/* readMediaDeliveryChangeRetentionCursor */
          SELECT xmin::text AS version, cursor_change_id, sweep_upper_bound_change_id
          FROM media_delivery_change_retention_cursors WHERE is_singleton`)
      ).rows[0]!
    },
    upperBound: progress => progress.sweep_upper_bound_change_id ?? cutoffId,
    select: async (query, progress, upperBound, limit) => {
      const lower = options.lowerBoundDate ? 'AND id >= $3::uuid' : ''
      const { rows } = await query<{ id: string }>(
        `/* selectMediaDeliveryChangeRetentionPage */
        SELECT id FROM media_delivery_registry_changes
        WHERE id < $1::uuid
          AND id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
          AND NOT (change_type = 'completed' AND desired_state = 'withheld')
          ${lower}${options.changeIds ? `${options.lowerBoundDate ? '\n          ' : ''}AND id = ANY($${options.lowerBoundDate ? 4 : 3}::uuid[])` : ''}
        ORDER BY id LIMIT $${options.lowerBoundDate ? (options.changeIds ? 5 : 4) : options.changeIds ? 4 : 3}`,
        [
          upperBound,
          progress.cursor_change_id,
          ...(options.lowerBoundDate ? [getMinUuidv7ForDate(options.lowerBoundDate)] : []),
          ...(options.changeIds ? [options.changeIds] : []),
          limit,
        ],
      )
      return rows
    },
    apply: async (query, page, upperBound) => {
      await query(
        `/* authorizeMediaDeliveryChangeRetention */
        SELECT set_config('app.media_delivery_retention_cutoff_id', $1::text, TRUE),
          set_config('app.media_delivery_retention_cutoff_at', $2::text, TRUE)`,
        [upperBound, cutoff],
      )
      return deleteMediaDeliveryChangePage(
        query,
        page.map(row => row.id),
        upperBound,
        cutoff,
      )
    },
    checkpoint: async (query, { progress, last, hasMore, upperBound }) => {
      // The other lane can finish a sweep and restore both NULLs. Compare xmin within this page transaction to detect that write.
      await query(
        `/* checkpointMediaDeliveryChangeRetentionPage */
        UPDATE media_delivery_change_retention_cursors
        SET cursor_change_id = $1::uuid, sweep_upper_bound_change_id = $2::uuid
        WHERE is_singleton
          AND cursor_change_id IS NOT DISTINCT FROM $3::uuid
          AND sweep_upper_bound_change_id IS NOT DISTINCT FROM $4::uuid
          AND xmin::text = $5`,
        [
          hasMore ? last!.id : null,
          hasMore ? upperBound : null,
          progress.cursor_change_id,
          progress.sweep_upper_bound_change_id,
          progress.version,
        ],
      )
    },
    continuation: last => last.id,
  })
}
