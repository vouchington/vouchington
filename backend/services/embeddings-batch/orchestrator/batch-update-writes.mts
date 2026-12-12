import { write, type TransactionQuery } from '@data-stores/psql'

// Post and feed item batches change only embedding columns, preserving publication eligibility.
export async function updateBatchPostEmbeddings(
  entityIds: readonly string[],
  options: { query: TransactionQuery },
): Promise<{ id: string }[]> {
  const { rows } = await write<{ id: string }>(
    `/* applyBatchUpdates */ UPDATE posts
      SET gemini_embedding_2_input_sha256 = u.content_sha256,
        gemini_embedding_2_embedding = cache.embedding,
        gemini_embedding_2_embedding_created_at = NOW(),
        gemini_embedding_2_input_token_count = cache.input_token_count
      FROM temp_embedding_updates u
      JOIN gemini_embedding_2_embeddings cache ON cache.content_sha256 = u.content_sha256
      WHERE posts.id = ANY($1::uuid[])
        AND posts.id = u.entity_id::uuid
        AND posts.gemini_embedding_2_content_sha256 = u.content_sha256
      RETURNING posts.id`,
    [entityIds],
    options,
  )
  return rows
}

export async function updateBatchFeedItems(
  entityIds: readonly string[],
  options: { query: TransactionQuery },
): Promise<{ id: string }[]> {
  const { rows } = await write<{ id: string }>(
    `/* applyBatchUpdates */ UPDATE rss_feed_items
      SET gemini_embedding_2_input_sha256 = u.content_sha256,
        gemini_embedding_2_embedding = cache.embedding,
        gemini_embedding_2_embedding_created_at = NOW(),
        gemini_embedding_2_input_token_count = cache.input_token_count
      FROM temp_embedding_updates u
      JOIN gemini_embedding_2_embeddings cache ON cache.content_sha256 = u.content_sha256
      WHERE rss_feed_items.id = ANY($1::uuid[])
        AND rss_feed_items.id = u.entity_id::uuid
        AND rss_feed_items.gemini_embedding_2_content_sha256 = u.content_sha256
      RETURNING rss_feed_items.id`,
    [entityIds],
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
