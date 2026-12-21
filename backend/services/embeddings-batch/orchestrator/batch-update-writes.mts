import { write, type TransactionQuery } from '@data-stores/psql'
import { reconciliationTargets, type ReconciliationTable } from './reconcile-existing-writes.mts'

export async function updateBatchEmbeddings(
  tableName: ReconciliationTable,
  entityIds: readonly string[],
  options: { query: TransactionQuery },
): Promise<{ id: string }[]> {
  const target = reconciliationTargets.find(entry => entry.table === tableName)
  if (!target) throw new Error(`Invalid table name: ${tableName}`)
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
    options,
  )
  return rows
}
