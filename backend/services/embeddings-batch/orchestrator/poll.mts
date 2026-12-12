import { beginTransaction, read } from '@data-stores/psql'
import { findVertexBatch, retrieveVertexBatch } from '../provider.mts'
import { lifecycleColumnForVertexState } from '../derive-status.mts'
import { cleanupBatchMembership } from './cleanup.mts'

export const processBatch = async (batchId: string): Promise<void> => {
  const { rows: batchRows } = await read<{
    id: string
    job_name: string | null
    completed_at: Date | null
    failed_at: Date | null
    cancelled_at: Date | null
  }>(
    `/* processBatch */
    SELECT id, job_name, completed_at, failed_at, cancelled_at
    FROM gemini_embedding_batches
    WHERE id = $1
  `,
    [batchId],
  )

  if (batchRows.length === 0) {
    throw new Error(`Batch not found: ${batchId}`)
  }

  const persistedBatch = batchRows[0]
  if (persistedBatch.completed_at !== null) {
    return
  }
  if (persistedBatch.failed_at !== null || persistedBatch.cancelled_at !== null) {
    // Duplicate polls must preserve failed ingestion memberships until batch retention.
    if (persistedBatch.cancelled_at !== null) await cleanupBatchMembership(batchId)
    return
  }

  const batch =
    persistedBatch.job_name === null
      ? await findVertexBatch(batchId)
      : await retrieveVertexBatch(persistedBatch.job_name)
  await using query = await beginTransaction()
  // Reconcile a lost receipt before allowing another paid request. Missing jobs become
  // retryable after the two-hour receipt window, rather than retaining locks indefinitely.
  if (!batch) {
    const expired = await query(
      `/* processBatch unresolved submission */
      UPDATE gemini_embedding_batches
      SET failed_at = CURRENT_TIMESTAMP, data = data || '{"state":"JOB_STATE_FAILED"}'::jsonb
      WHERE id = $1 AND job_name IS NULL AND failed_at IS NULL AND cancelled_at IS NULL
        AND completed_at IS NULL AND submitted_at < CURRENT_TIMESTAMP - INTERVAL '2 hours'`,
      [batchId],
    )
    if (expired.rowCount) {
      await query(
        `/* processBatch unresolved unlock */
      -- no-mistakes-bound postgres-bounded-statements rows<=1000000: A batch holds at most max_requests_per_file entity rows (hard max 1000000); the delete targets only that batch.
      DELETE FROM gemini_embedding_batch_entities WHERE batch_id = $1`,
        [batchId],
      )
    }
    await query.commit()
    return
  }
  const status = batch.state || 'JOB_STATE_PENDING'
  // Treat unrecognised statuses as failed to prevent indefinite polling
  const column = lifecycleColumnForVertexState(status) ?? 'failed_at'
  const serializedBatch = JSON.stringify(
    Object.fromEntries(
      Object.entries(batch).filter(
        ([key]) => !['name', 'model', 'jobName', 'modelId'].includes(key),
      ),
    ),
  )
  const transitionParams = [batchId, serializedBatch, batch.name]
  const transition =
    column === 'submitted_at'
      ? await query(
          `/* processBatch */
    UPDATE gemini_embedding_batches
    SET data = data || $2::jsonb,
        job_name = COALESCE(job_name, $3),
        submitted_at = COALESCE(submitted_at, CURRENT_TIMESTAMP)
    WHERE id = $1
      AND completed_at IS NULL
      AND failed_at IS NULL
      AND cancelled_at IS NULL
  `,
          transitionParams,
        )
      : column === 'failed_at'
        ? await query(
            `/* processBatch */
    UPDATE gemini_embedding_batches
    SET data = data || $2::jsonb,
        job_name = COALESCE(job_name, $3),
        failed_at = COALESCE(failed_at, CURRENT_TIMESTAMP)
    WHERE id = $1
      AND completed_at IS NULL
      AND failed_at IS NULL
      AND cancelled_at IS NULL
  `,
            transitionParams,
          )
        : column === 'cancelled_at'
          ? await query(
              `/* processBatch */
    UPDATE gemini_embedding_batches
    SET data = data || $2::jsonb,
        job_name = COALESCE(job_name, $3),
        cancelled_at = COALESCE(cancelled_at, CURRENT_TIMESTAMP)
    WHERE id = $1
      AND completed_at IS NULL
      AND failed_at IS NULL
      AND cancelled_at IS NULL
  `,
              transitionParams,
            )
          : await query(
              `/* processBatch */
    UPDATE gemini_embedding_batches
    SET data = data || $2::jsonb,
        job_name = COALESCE(job_name, $3),
        in_progress_at = COALESCE(in_progress_at, CURRENT_TIMESTAMP)
    WHERE id = $1
      AND completed_at IS NULL
      AND failed_at IS NULL
      AND cancelled_at IS NULL
  `,
              transitionParams,
            )

  if ((transition.rowCount ?? 0) > 0 && (column === 'failed_at' || column === 'cancelled_at')) {
    await query(
      `/* processBatch terminal unlock */
      -- no-mistakes-bound postgres-bounded-statements rows<=1000000: A batch holds at most max_requests_per_file entity rows (hard max 1000000); the delete targets only that batch.
      DELETE FROM gemini_embedding_batch_entities WHERE batch_id = $1`,
      [batchId],
    )
  }
  await query.commit()
}

export { retrieveVertexBatch } from '../provider.mts'

export async function completeBatchIngestion(batchId: string): Promise<void> {
  await using query = await beginTransaction()
  const completed = await query(
    `/* completeBatchIngestion */ UPDATE gemini_embedding_batches
    SET completed_at = CURRENT_TIMESTAMP
    WHERE id = $1 AND completed_at IS NULL AND failed_at IS NULL AND cancelled_at IS NULL`,
    [batchId],
  )
  if (completed.rowCount) {
    await query(
      `/* completeBatchIngestion cleanup */
      -- no-mistakes-bound postgres-bounded-statements rows<=1000000: A batch holds at most max_requests_per_file entity rows (hard max 1000000); the delete targets only that batch.
      DELETE FROM gemini_embedding_batch_entities WHERE batch_id = $1`,
      [batchId],
    )
  }
  await query.commit()
}
