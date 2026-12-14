import {
  COPYRIGHT_AI_RUN_KINDS,
  deleteExpiredCopyrightAiRunBatch,
  sweepCopyrightOperationalRetention,
} from '@services/copyright-notices'
import { getMinUuidv7ForDate } from '@modules/utils'
import { getRetentionCutoffDate, normalizeRetentionDays } from './cleanup-options.mts'
import { DEFAULT_BATCH_SIZE } from './cleanup-batches.mts'
import { runBoundedBatches } from './run-bounded-batches.mts'

export type CopyrightAiRunCleanupOptions = {
  batchSize?: number
  maxBatches: number
  retentionDays?: number
  now?: Date
}

/** Delete payloadless admissions and erase expired working copies independently. */
export async function cleanupCopyrightAiRuns(
  options: CopyrightAiRunCleanupOptions,
): Promise<{ deleted: number; hasMore: boolean }> {
  const retentionDays = normalizeRetentionDays(options.retentionDays, 90)
  const now = options.now ?? new Date()
  const cutoffId = getMinUuidv7ForDate(getRetentionCutoffDate(retentionDays, now))
  const results = await Promise.all(
    COPYRIGHT_AI_RUN_KINDS.map(kind =>
      // no-mistakes-disable-next-line query-reached-per-item: Each run kind has a separate table and drains its own capped UUID-ordered DELETE pages. A short page ends only that table's pass.
      runBoundedBatches(options, batchSize =>
        deleteExpiredCopyrightAiRunBatch(kind, cutoffId, batchSize),
      ),
    ),
  )
  const outputs = await sweepCopyrightOperationalRetention('email_recommendation_outputs', {
    now,
    retentionDays,
    batchSize: options.batchSize ?? DEFAULT_BATCH_SIZE,
    maxBatches: options.maxBatches,
  })
  return {
    deleted: results.reduce((total, result) => total + result.deleted, 0),
    hasMore: outputs.hasMore || results.some(result => result.hasMore),
  }
}
