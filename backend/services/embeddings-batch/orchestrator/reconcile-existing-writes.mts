import { write, type TransactionQuery } from '@data-stores/psql'

export const reconciliationTargets = [
  { table: 'posts', key: 'post_id' },
  { table: 'topics', key: 'topic_id' },
  { table: 'rss_feed_items', key: 'rss_feed_item_id' },
] as const

export type ReconciliationTable = (typeof reconciliationTargets)[number]['table']

export async function updateReconciliationRows(
  tableName: ReconciliationTable,
  candidateIds: readonly string[],
  { query }: { query: TransactionQuery },
): Promise<string[]> {
  const target = reconciliationTargets.find(entry => entry.table === tableName)
  if (!target) throw new Error('Invalid reconciliation table')
  const { rows } = await write<{ id: string }>(
    `/* copyExistingEmbeddings */
      UPDATE ${target.table} AS entity
      SET gemini_embedding_2_input_sha256 = existing.content_sha256,
        gemini_embedding_2_embedding = existing.embedding,
        gemini_embedding_2_embedding_created_at = NOW(),
        gemini_embedding_2_input_token_count = existing.input_token_count
      FROM gemini_embedding_2_embeddings existing
      WHERE entity.gemini_embedding_2_content_sha256 = existing.content_sha256
        AND entity.id = ANY($1::uuid[])
        AND (
          entity.gemini_embedding_2_input_sha256 IS NULL
          OR entity.gemini_embedding_2_input_sha256 != entity.gemini_embedding_2_content_sha256
        )
        AND NOT EXISTS (
          SELECT 1 FROM gemini_embedding_batch_entities e
          JOIN gemini_embedding_batches b ON b.id = e.batch_id
          WHERE b.completed_at IS NULL AND b.failed_at IS NULL AND b.cancelled_at IS NULL
            AND e.${target.key} = entity.id
        )
        AND entity.deleted_at IS NULL
        ${target.table === 'topics' ? 'AND entity.merged_into_topic_id IS NULL' : ''}
      RETURNING entity.id`,
    [candidateIds],
    { query },
  )
  return rows.map(row => row.id)
}
