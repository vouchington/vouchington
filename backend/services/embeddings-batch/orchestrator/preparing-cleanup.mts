import { write } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { getBatchListingPageSize } from '@services/embeddings/batch/config'

/** A remote submit is impossible before submitted_at is durably set. */
export async function cleanupAbandonedPreparingBatches(ttlHours: number): Promise<void> {
  const cutoff = getMinUuidv7ForDate(new Date(Date.now() - ttlHours * 60 * 60_000))
  await write(
    `/* cleanupAbandonedPreparingBatches */
    WITH expired AS (
      SELECT id FROM gemini_embedding_batches
      WHERE submitted_at IS NULL AND completed_at IS NULL
        AND failed_at IS NULL AND cancelled_at IS NULL AND id < $1::uuid
      ORDER BY id LIMIT $2
    )
    DELETE FROM gemini_embedding_batches batch USING expired
    WHERE batch.id = expired.id
      AND batch.submitted_at IS NULL AND batch.completed_at IS NULL
      AND batch.failed_at IS NULL AND batch.cancelled_at IS NULL`,
    [cutoff, getBatchListingPageSize()],
  )
}
