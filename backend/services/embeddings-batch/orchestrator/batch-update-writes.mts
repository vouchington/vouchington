import { write, type TransactionQuery } from '@data-stores/psql'
import { reconciliationTargets, type ReconciliationTable } from './reconcile-existing-writes.mts'

export async function updateBatchEmbeddings(
  tableName: ReconciliationTable,
  entityIds: readonly string[],
  { query }: { query: TransactionQuery },
): Promise<{ id: string }[]> {
  const target = reconciliationTargets.find(entry => entry.table === tableName)
  if (!target) throw new Error(`Invalid table name: ${tableName}`)

  await query(
    `/* applyBatchUpdates */ INSERT INTO gemini_embedding_2_embeddings (content_sha256, embedding, input_token_count)
      SELECT DISTINCT ON (content_sha256) content_sha256, embedding, input_token_count
      FROM temp_embedding_updates
      ORDER BY content_sha256, input_token_count NULLS LAST
      ON CONFLICT (content_sha256) DO UPDATE
        SET input_token_count = EXCLUDED.input_token_count
        WHERE gemini_embedding_2_embeddings.input_token_count IS NULL
          AND EXCLUDED.input_token_count IS NOT NULL`,
  )

  const { rows } = await write<{ id: string }>(
    `/* applyBatchUpdates */ UPDATE ${target.table} AS entity
      SET gemini_embedding_2_input_sha256 = u.content_sha256,
        gemini_embedding_2_embedding = cache.embedding,
        gemini_embedding_2_embedding_created_at = NOW(),
        gemini_embedding_2_input_token_count = cache.input_token_count
      FROM temp_embedding_updates u
      JOIN gemini_embedding_2_embeddings cache ON cache.content_sha256 = u.content_sha256
      WHERE entity.id = ANY($1::uuid[])
        AND entity.id = u.entity_id::uuid
        AND entity.gemini_embedding_2_content_sha256 = u.content_sha256
        ${target.table === 'topics' ? 'AND entity.deleted_at IS NULL AND entity.merged_into_topic_id IS NULL' : ''}
      RETURNING entity.id`,
    [entityIds],
    { query },
  )
  return rows
}
