import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import pgvector from 'pgvector/pg'
import { beginTransaction, write } from '@data-stores/psql'
import { from as copyFrom } from 'pg-copy-streams'
import { addEmbeddingHashesToBloomFilter } from './bloom-filter/bloom-filter.mts'

export async function insertCentralizedEmbeddingsBulk(
  embeddings: Array<{
    content_sha256: Buffer
    embedding: number[]
    input_token_count?: number | null
  }>,
): Promise<void> {
  if (embeddings.length === 0) return

  // This transaction owns its connection and drops the session-local staging table on commit.
  await using query = await beginTransaction()

  await query(
    `/* insertCentralizedEmbeddingsBulk */ CREATE TEMP TABLE temp_centralized_embeddings (
        content_sha256 BYTEA NOT NULL,
        embedding halfvec(1536) NOT NULL,
        input_token_count INT
      ) ON COMMIT DROP`,
  )

  const copyStream = query.client.query(
    copyFrom(
      `COPY temp_centralized_embeddings (content_sha256, embedding, input_token_count) FROM STDIN WITH (FORMAT CSV)`,
    ),
  )
  await pipeline(Readable.from(generateCsvRows(embeddings)), copyStream)

  await query(
    `/* insertCentralizedEmbeddingsBulk */ INSERT INTO gemini_embedding_2_embeddings (content_sha256, embedding, input_token_count)
      SELECT DISTINCT ON (content_sha256) content_sha256, embedding, input_token_count
      FROM temp_centralized_embeddings
      ORDER BY content_sha256, input_token_count NULLS LAST
      ON CONFLICT (content_sha256) DO UPDATE
        SET input_token_count = EXCLUDED.input_token_count
        WHERE gemini_embedding_2_embeddings.input_token_count IS NULL
          AND EXCLUDED.input_token_count IS NOT NULL`,
  )

  await query.commit()

  const hexHashes = embeddings.map(e => e.content_sha256.toString('hex'))
  await addEmbeddingHashesToBloomFilter(hexHashes)
}

async function* generateCsvRows(
  embeddings: Array<{
    content_sha256: Buffer
    embedding: number[]
    input_token_count?: number | null
  }>,
): AsyncGenerator<string> {
  for (const emb of embeddings) {
    const tokenCount = emb.input_token_count ?? ''
    yield `\\x${emb.content_sha256.toString('hex')},"[${emb.embedding.join(',')}]",${tokenCount}\n`
  }
}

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
