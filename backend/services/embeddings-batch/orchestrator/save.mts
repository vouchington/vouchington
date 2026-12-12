import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { beginTransaction } from '@data-stores/psql'
import { EMBEDDING_TABLES as embeddingTables } from '@services/embeddings/config'
import { addEmbeddingHashesToBloomFilter } from '@services/embeddings/bloom-filter/bloom-filter'
import { from as copyFrom } from 'pg-copy-streams'
import type { BatchUpdateItem } from '@services/embeddings/batch/types'
import { updateBatchTopics } from './topic-embedding-writes.mts'
import { updateBatchPostEmbeddings, updateBatchFeedItems } from './reconcile-existing-writes.mts'
import { csvEscape } from './csv.mts'

// Crawl chunks use a composite key and their own batch writer.
const EMBEDDING_TABLES = embeddingTables.filter(table => table !== 'crawl_chunks')
type EmbeddingTable = (typeof EMBEDDING_TABLES)[number]

export async function applyBatchUpdates(
  tableName: EmbeddingTable,
  items: BatchUpdateItem[],
): Promise<string[]> {
  if (items.length === 0) return []
  if (!EMBEDDING_TABLES.includes(tableName)) {
    throw new Error(`Invalid table name: ${tableName}`)
  }

  await using query = await beginTransaction()

  await query(
    `/* applyBatchUpdates */ CREATE TEMP TABLE temp_embedding_updates (
        entity_id TEXT NOT NULL,
        content_sha256 BYTEA NOT NULL,
        embedding halfvec(1536) NOT NULL,
        input_token_count INT
      ) ON COMMIT DROP`,
  )

  const copyStream = query.client.query(
    copyFrom(
      `COPY temp_embedding_updates (entity_id, content_sha256, embedding, input_token_count) FROM STDIN WITH (FORMAT CSV)`,
    ),
  )
  await pipeline(Readable.from(generateEntityCsvRows(items)), copyStream)

  // Pre-lock target entity rows in ascending id order BEFORE the embedding upsert so
  // that both lock acquisitions happen in a consistent order (entity then embedding).
  // Without this, a concurrent transaction that already holds an entity row lock and then
  // needs an embedding lock can deadlock with us if we hold the embedding lock first.
  const entityIds = items.map(item => item.entity_id)
  await query(
    `/* applyBatchUpdates lockRows */
      /* deadlock-safe: ORDER BY id is the primary key of every EMBEDDING_TABLES entry; the interpolated name hides that from the rule */
      SELECT id FROM ${tableName}
      WHERE id = ANY($1::uuid[])
      ORDER BY id
      FOR UPDATE`,
    [entityIds],
  )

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

  let rows: { id: string }[]
  switch (tableName) {
    case 'topics':
      rows = await updateBatchTopics(entityIds, { query })
      break
    case 'posts':
      rows = await updateBatchPostEmbeddings(entityIds, { query })
      break
    case 'rss_feed_items':
      rows = await updateBatchFeedItems(entityIds, { query })
      break
  }
  const updatedIds = rows.map(row => row.id)

  await query.commit()

  const hexHashes = items.map(item => item.content_sha256.toString('hex'))
  await addEmbeddingHashesToBloomFilter(hexHashes)
  return updatedIds
}

async function* generateEntityCsvRows(items: BatchUpdateItem[]): AsyncGenerator<string> {
  for (const item of items) {
    const tokenCount = item.input_token_count ?? ''
    yield `${csvEscape(item.entity_id)},\\x${item.content_sha256.toString('hex')},"[${item.embedding.join(',')}]",${tokenCount}\n`
  }
}
