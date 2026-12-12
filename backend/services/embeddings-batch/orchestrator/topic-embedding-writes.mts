import { write, type TransactionQuery } from '@data-stores/psql'

export async function updateReconciledTopics(
  lockedIds: readonly string[],
  options: { query: TransactionQuery },
): Promise<{ id: string }[]> {
  const { rows } = await write<{ id: string }>(
    `/* copyExistingEmbeddings */
      UPDATE topics
      SET gemini_embedding_2_input_sha256 = existing.content_sha256,
        gemini_embedding_2_embedding = existing.embedding,
        gemini_embedding_2_embedding_created_at = NOW(),
        gemini_embedding_2_input_token_count = existing.input_token_count
      FROM gemini_embedding_2_embeddings existing
      WHERE topics.gemini_embedding_2_content_sha256 = existing.content_sha256
        AND topics.id = ANY($1::uuid[])
        AND (
          topics.gemini_embedding_2_input_sha256 IS NULL
          OR topics.gemini_embedding_2_input_sha256 != topics.gemini_embedding_2_content_sha256
        )
        AND NOT EXISTS (
          SELECT 1 FROM gemini_embedding_batch_entities e
          JOIN gemini_embedding_batches b ON b.id = e.batch_id
          WHERE b.completed_at IS NULL AND b.failed_at IS NULL AND b.cancelled_at IS NULL
            AND e.topic_id = topics.id
        )
        AND topics.deleted_at IS NULL AND topics.merged_into_topic_id IS NULL
      RETURNING topics.id`,
    [lockedIds],
    options,
  )
  return rows
}

export async function updateBatchTopics(
  entityIds: readonly string[],
  options: { query: TransactionQuery },
): Promise<{ id: string }[]> {
  const { rows } = await write<{ id: string }>(
    `/* applyBatchUpdates */ UPDATE topics
      SET gemini_embedding_2_input_sha256 = u.content_sha256,
        gemini_embedding_2_embedding = cache.embedding,
        gemini_embedding_2_embedding_created_at = NOW(),
        gemini_embedding_2_input_token_count = cache.input_token_count
      FROM temp_embedding_updates u
      JOIN gemini_embedding_2_embeddings cache ON cache.content_sha256 = u.content_sha256
      WHERE topics.id = ANY($1::uuid[])
        AND topics.id = u.entity_id::uuid
        AND topics.gemini_embedding_2_content_sha256 = u.content_sha256
        AND topics.deleted_at IS NULL AND topics.merged_into_topic_id IS NULL
      RETURNING topics.id`,
    [entityIds],
    options,
  )
  return rows
}
