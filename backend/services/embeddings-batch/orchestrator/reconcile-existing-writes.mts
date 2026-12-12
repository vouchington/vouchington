import { write, type TransactionQuery } from '@data-stores/psql'
import { updateReconciledTopics } from './topic-embedding-writes.mts'

export type ReconciliationTable = 'posts' | 'topics' | 'rss_feed_items'

export async function lockReconciliationRows(
  query: TransactionQuery,
  tableName: ReconciliationTable,
  candidateIds: readonly string[],
): Promise<string[]> {
  let rows: { id: string }[]
  if (tableName === 'topics') {
    ;({ rows } = await query<{ id: string }>(
      `/* copyExistingEmbeddings lockRows */
      SELECT topics.id
      FROM topics
      JOIN gemini_embedding_2_embeddings existing
        ON topics.gemini_embedding_2_content_sha256 = existing.content_sha256
      WHERE (
        topics.gemini_embedding_2_input_sha256 IS NULL
        OR topics.gemini_embedding_2_input_sha256 != topics.gemini_embedding_2_content_sha256
      )
      AND topics.id = ANY($1::uuid[])
      AND NOT EXISTS (
        SELECT 1 FROM gemini_embedding_batch_entities e
        JOIN gemini_embedding_batches b ON b.id = e.batch_id
        WHERE b.completed_at IS NULL AND b.failed_at IS NULL AND b.cancelled_at IS NULL
          AND e.topic_id = topics.id
      )
      AND topics.deleted_at IS NULL AND topics.merged_into_topic_id IS NULL
      ORDER BY topics.id
      /* deadlock-safe: SKIP LOCKED plus ORDER BY id */
      FOR UPDATE OF topics SKIP LOCKED`,
      [candidateIds],
    ))
  } else if (tableName === 'posts') {
    ;({ rows } = await query<{ id: string }>(
      `/* copyExistingEmbeddings lockRows */
      SELECT posts.id
      FROM posts
      JOIN gemini_embedding_2_embeddings existing
        ON posts.gemini_embedding_2_content_sha256 = existing.content_sha256
      WHERE (
        posts.gemini_embedding_2_input_sha256 IS NULL
        OR posts.gemini_embedding_2_input_sha256 != posts.gemini_embedding_2_content_sha256
      )
      AND posts.id = ANY($1::uuid[])
      AND NOT EXISTS (
        SELECT 1 FROM gemini_embedding_batch_entities e
        JOIN gemini_embedding_batches b ON b.id = e.batch_id
        WHERE b.completed_at IS NULL AND b.failed_at IS NULL AND b.cancelled_at IS NULL
          AND e.post_id = posts.id
      )
      AND posts.deleted_at IS NULL
      ORDER BY posts.id
      /* deadlock-safe: SKIP LOCKED plus ORDER BY id */
      FOR UPDATE OF posts SKIP LOCKED`,
      [candidateIds],
    ))
  } else {
    ;({ rows } = await query<{ id: string }>(
      `/* copyExistingEmbeddings lockRows */
      SELECT rss_feed_items.id
      FROM rss_feed_items
      JOIN gemini_embedding_2_embeddings existing
        ON rss_feed_items.gemini_embedding_2_content_sha256 = existing.content_sha256
      WHERE (
        rss_feed_items.gemini_embedding_2_input_sha256 IS NULL
        OR rss_feed_items.gemini_embedding_2_input_sha256 != rss_feed_items.gemini_embedding_2_content_sha256
      )
      AND rss_feed_items.id = ANY($1::uuid[])
      AND NOT EXISTS (
        SELECT 1 FROM gemini_embedding_batch_entities e
        JOIN gemini_embedding_batches b ON b.id = e.batch_id
        WHERE b.completed_at IS NULL AND b.failed_at IS NULL AND b.cancelled_at IS NULL
          AND e.rss_feed_item_id = rss_feed_items.id
      )
      AND rss_feed_items.deleted_at IS NULL
      ORDER BY rss_feed_items.id
      /* deadlock-safe: SKIP LOCKED plus ORDER BY id */
      FOR UPDATE OF rss_feed_items SKIP LOCKED`,
      [candidateIds],
    ))
  }
  return rows.map(row => row.id)
}

export async function updateReconciliationRows(
  query: TransactionQuery,
  tableName: ReconciliationTable,
  lockedIds: readonly string[],
): Promise<string[]> {
  let rows: { id: string }[]
  if (tableName === 'topics') {
    rows = await updateReconciledTopics(lockedIds, { query })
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
      [lockedIds],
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
      [lockedIds],
      { query },
    ))
  }
  return rows.map(row => row.id)
}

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
