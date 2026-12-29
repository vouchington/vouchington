import pgvector from 'pgvector/pg'
import { write } from '@data-stores/psql'
import { addEmbeddingHashesToBloomFilter } from './bloom-filter/bloom-filter.mts'

export async function insertCentralizedEmbedding(
  hash: Buffer,
  embedding: number[],
  tokens: number | null,
): Promise<void> {
  await write(
    `/* insertCentralizedEmbedding */
    INSERT INTO gemini_embedding_2_embeddings (content_sha256, embedding, input_token_count)
    VALUES ($1, $2, $3)
    ON CONFLICT (content_sha256) DO NOTHING`,
    [hash, pgvector.toSql(embedding), tokens],
  )
  await addEmbeddingHashesToBloomFilter([hash.toString('hex')])
}
