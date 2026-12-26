import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { getBatchListingPageSize } from '../config.mts'
import {
  toBatchListingPage,
  type BatchListingCursor,
  type BatchListingPage,
} from './listing-page.mts'
import { read, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'

export const getPendingBatches = async (
  cursor?: BatchListingCursor,
): Promise<BatchListingPage<{ id: string }>> => {
  const limit = getBatchListingPageSize()
  const throughId = cursor?.throughId ?? getMinUuidv7ForDate(new Date(Date.now() + 1))
  const { rows } = await read<{ id: string }>(
    `/* getPendingBatches */
    SELECT id FROM gemini_embedding_batches
    WHERE submitted_at IS NOT NULL AND completed_at IS NULL
      AND failed_at IS NULL AND cancelled_at IS NULL
      AND ($1::uuid IS NULL OR id > $1::uuid) AND id < $2::uuid
    ORDER BY id LIMIT $3`,
    [cursor?.afterId ?? null, throughId, limit + 1],
  )
  return toBatchListingPage(rows, limit, throughId)
}

export const getBatchRecordsCreatedInLastHour = async (
  referenceTime: Date,
  options: QueryOptions = {},
  excludeBatchId?: string,
): Promise<number> => {
  const referenceTimeUtc = referenceTime.toISOString()
  const { rows } = await read<{ records: string }>(
    `/* getBatchRecordsCreatedInLastHour */
    SELECT COALESCE(SUM(records), 0) as records
    FROM gemini_embedding_batches
    -- UUIDv7 timestamps have millisecond precision, so the next millisecond
    -- is the first one strictly after the one-hour cutoff.
    WHERE id >= fn_min_uuidv7($1::timestamptz - INTERVAL '1 hour' + INTERVAL '1 millisecond')
      AND ($2::uuid IS NULL OR id <> $2::uuid OR submitted_at IS NOT NULL)
  `,
    [referenceTimeUtc, excludeBatchId ?? null],
    options,
  )

  return Number.parseInt(rows[0]?.records || '0', 10)
}

export const getActiveBatchStats = async (
  options: QueryOptions = {},
): Promise<{
  count: number
  inputSizeMB: number
}> => {
  const { rows } = await read<{ count: string; input_size_mb: number }>(
    `/* getActiveBatchStats */
    SELECT
      COUNT(*) as count,
      COALESCE(SUM((data->'metadata'->>'inputSizeMB')::DOUBLE PRECISION), 0) as input_size_mb
    FROM gemini_embedding_batches
    WHERE submitted_at IS NOT NULL
      AND completed_at IS NULL
      AND failed_at IS NULL
      AND cancelled_at IS NULL
  `,
    [],
    options,
  )

  return {
    count: Number.parseInt(rows[0]?.count || '0', 10),
    inputSizeMB: rows[0]?.input_size_mb || 0,
  }
}

export const getBatchInfo = async (
  batchId: string,
): Promise<{
  job_type: string
  data: Record<string, unknown>
  completed_at: Date | null
  failed_at: Date | null
  cancelled_at: Date | null
} | null> => {
  // Read right after processBatch updates the row, so a lagging replica would show the old state.
  const { rows } = await write<{
    job_type: string
    data: Record<string, unknown>
    completed_at: Date | null
    failed_at: Date | null
    cancelled_at: Date | null
  }>(
    `/* getBatchInfo */
    SELECT job_type, data, completed_at, failed_at, cancelled_at
    FROM gemini_embedding_batches
    WHERE id = $1
  `,
    [batchId],
  )

  if (rows.length === 0) {
    return null
  }

  return {
    job_type: rows[0].job_type,
    data: rows[0].data,
    completed_at: rows[0].completed_at,
    failed_at: rows[0].failed_at,
    cancelled_at: rows[0].cancelled_at,
  }
}
