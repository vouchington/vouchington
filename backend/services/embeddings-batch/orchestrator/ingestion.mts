import { beginTransaction } from '@data-stores/psql'
import { getIngestionBackoffLimits } from '@services/embeddings/batch/config'

/** GlideMQ owns retry accounting; every result write is idempotent by canonical content hash. */
export async function ingestBatchResults(
  batchId: string,
  ingest: () => Promise<void>,
  finalAttempt: boolean,
): Promise<void> {
  try {
    await ingest()
  } catch (err) {
    if (finalAttempt) await failBatchIngestion(batchId)
    // Ingestion HTTP failures consume ordinary queue attempts, including permanent 4xx.
    // Keep their status below the top level so the outer provider-poll policy cannot defer them.
    throw new Error('Vertex batch result ingestion failed', { cause: err })
  }
}

export async function failBatchIngestion(batchId: string): Promise<void> {
  await failBatchIngestions([batchId])
}

export async function failBatchIngestions(
  batchIds: readonly string[],
  staleTtlHours?: number,
): Promise<void> {
  if (!batchIds.length) return
  await using query = await beginTransaction()
  const failed = await query<{ id: string }>(
    `/* failBatchIngestion */ UPDATE gemini_embedding_batches
    SET failed_at = CURRENT_TIMESTAMP
    WHERE id = ANY($1::uuid[]) AND completed_at IS NULL AND failed_at IS NULL AND cancelled_at IS NULL
      AND ($2::int IS NULL OR submitted_at < CURRENT_TIMESTAMP - $2::int * INTERVAL '1 hour')
    RETURNING id`,
    [batchIds, staleTtlHours ?? null],
  )
  const failedIds = failed.rows.map(row => row.id)
  if (staleTtlHours !== undefined && failedIds.length) {
    // Stale cleanup has already waited out the batch lifetime.
    await query(
      `/* failBatchIngestion membership */
      DELETE FROM gemini_embedding_batch_entities WHERE batch_id = ANY($1::uuid[])`,
      [failedIds],
    )
  } else if (failedIds.length) {
    const { attempts, hours } = getIngestionBackoffLimits()
    // The guarded transition above counts a paid batch once, even on duplicate queue delivery.
    // Result validation can reject the entire output before identifying a particular bad record.
    await query(
      `/* recordBatchIngestionBackoff */
      UPDATE gemini_embedding_batch_entities member
      SET (failed_ingestion_attempts, next_eligible_at) = (
        SELECT attempt, CURRENT_TIMESTAMP + LEAST($3::int, 24 * power(2, attempt - 1)) * INTERVAL '1 hour'
        FROM (
          SELECT LEAST($2::int, 1 + COALESCE((
            SELECT previous.failed_ingestion_attempts
            FROM gemini_embedding_batch_entities previous
            WHERE previous.next_eligible_at IS NOT NULL
              AND (
                previous.topic_id = member.topic_id
                OR previous.post_id = member.post_id
                OR previous.rss_feed_item_id = member.rss_feed_item_id
                OR (previous.crawl_id = member.crawl_id AND previous.crawl_order_index = member.crawl_order_index)
                OR previous.image_id = member.image_id
              )
            ORDER BY previous.failed_ingestion_attempts DESC
            LIMIT 1
          ), 0)) AS attempt
        ) backoff
      )
      WHERE member.batch_id = ANY($1::uuid[])`,
      [failedIds, attempts, hours],
    )
  }
  await query.commit()
}
