import { write } from '@data-stores/psql'

export async function getGeminiEmbeddingBatchMissingForeignKeyCode(
  column: 'url_id' | 'crawl_id',
  batchId: string,
  missingForeignKeyId: string,
): Promise<string | undefined> {
  const sql =
    column === 'url_id'
      ? `/* schemaIngestionRelations */
         INSERT INTO gemini_embedding_batches (id, model_id, job_type, data, url_id)
         VALUES ($1, 'gemini-embedding-2', 'topics', '{}'::jsonb, $2)`
      : `/* schemaIngestionRelations */
         INSERT INTO gemini_embedding_batches (id, model_id, job_type, data, crawl_id)
         VALUES ($1, 'gemini-embedding-2', 'topics', '{}'::jsonb, $2)`
  try {
    await write(sql, [batchId, missingForeignKeyId])
  } catch (err) {
    return (err as { code?: string }).code
  }
  return undefined
}
