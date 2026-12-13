import { write, type TransactionQuery } from '@data-stores/psql'

export type ReconciliationTable = 'posts' | 'topics' | 'rss_feed_items'

export async function updateReconciliationRows(
  tableName: ReconciliationTable,
  candidateIds: readonly string[],
  { query }: { query: TransactionQuery },
): Promise<string[]> {
  let rows: { id: string }[]
  if (tableName === 'topics') {
    rows = await updateReconciledTopics(candidateIds, { query })
  } else if (tableName === 'posts') {
    ;({ rows } = await write<{ id: string }>(
      `/* copyExistingEmbeddings */
      UPDATE posts
      SET gemini_embedding_2_input_sha256 = existing.content_sha256,
        gemini_embedding_2_embedding = existing.embedding,
        gemini_embedding_2_embedding_created_at = NOW(),
        gemini_embedding_2_input_token_count = existing.input_token_count
      FROM gemini_embedding_2_embeddings existing
      WHERE posts.gemini_embedding_2_content_sha256 = existing.content_sha256
        AND posts.id = ANY($1::uuid[])
        AND (
          posts.gemini_embedding_2_input_sha256 IS NULL
          OR posts.gemini_embedding_2_input_sha256 != posts.gemini_embedding_2_content_sha256
        )
        AND NOT EXISTS (
          SELECT 1 FROM gemini_embedding_batch_entities e
          JOIN gemini_embedding_batches b ON b.id = e.batch_id
          WHERE b.completed_at IS NULL AND b.failed_at IS NULL AND b.cancelled_at IS NULL
            AND e.post_id = posts.id
        )
        AND posts.deleted_at IS NULL
      RETURNING posts.id`,
      [candidateIds],
      { query },
    ))
  } else {
    ;({ rows } = await write<{ id: string }>(
      `/* copyExistingEmbeddings */
      UPDATE rss_feed_items
      SET gemini_embedding_2_input_sha256 = existing.content_sha256,
        gemini_embedding_2_embedding = existing.embedding,
        gemini_embedding_2_embedding_created_at = NOW(),
        gemini_embedding_2_input_token_count = existing.input_token_count
      FROM gemini_embedding_2_embeddings existing
      WHERE rss_feed_items.gemini_embedding_2_content_sha256 = existing.content_sha256
        AND rss_feed_items.id = ANY($1::uuid[])
        AND (
          rss_feed_items.gemini_embedding_2_input_sha256 IS NULL
          OR rss_feed_items.gemini_embedding_2_input_sha256 != rss_feed_items.gemini_embedding_2_content_sha256
        )
        AND NOT EXISTS (
          SELECT 1 FROM gemini_embedding_batch_entities e
          JOIN gemini_embedding_batches b ON b.id = e.batch_id
          WHERE b.completed_at IS NULL AND b.failed_at IS NULL AND b.cancelled_at IS NULL
            AND e.rss_feed_item_id = rss_feed_items.id
        )
        AND rss_feed_items.deleted_at IS NULL
      RETURNING rss_feed_items.id`,
      [candidateIds],
      { query },
    ))
  }
  return rows.map(row => row.id)
}

async function updateReconciledTopics(
  candidateIds: readonly string[],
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
    [candidateIds],
    options,
  )
  return rows
}
