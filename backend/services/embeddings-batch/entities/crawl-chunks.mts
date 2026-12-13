import { addEmbeddingHashesToBloomFilter } from '@services/embeddings/bloom-filter/bloom-filter'
import { createPendingScan, type PendingScanOptions } from './scan-options.mts'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { beginTransaction, createAsyncGeneratorFromCursor } from '@data-stores/psql'
import { from as copyFrom } from 'pg-copy-streams'
import { EMBEDDINGS_TABLE } from '@services/embeddings/config'
import { activeBatchMembershipExistsClause } from '@services/embeddings/batch/membership-targets'
import { createCrawlChunkEntityId } from './crawl-chunk-entity-id.mts'

type PendingCrawlChunk = {
  id: string
  content: string
  content_sha256: Buffer
  url_id: string
  crawl_id: string
  order_index: number
}

export async function* streamPendingCrawlChunks(
  options: PendingScanOptions = {},
): AsyncGenerator<PendingCrawlChunk, void, unknown> {
  const scan = createPendingScan(options)
  const query = `/* streamPendingCrawlChunks */
    SELECT
      c.url_id,
      cc.crawl_id,
      cc.order_index,
      cc.markdown,
      cc.gemini_embedding_2_content_sha256
    FROM crawl_chunks cc
    INNER JOIN crawls c ON cc.crawl_id = c.id
    WHERE c.id < $1::uuid
      AND ($2::uuid IS NULL OR cc.crawl_id < $2::uuid OR (cc.crawl_id = $2::uuid AND cc.order_index > $3::integer))
      AND c.has_pending_embeddings = TRUE
      AND (
        cc.gemini_embedding_2_input_sha256 IS NULL
        OR cc.gemini_embedding_2_input_sha256 != cc.gemini_embedding_2_content_sha256
      )
      AND NOT ${activeBatchMembershipExistsClause('crawl_chunks', '(cc.crawl_id, cc.order_index)')}
    ORDER BY cc.crawl_id DESC, cc.order_index ASC
  `

  for await (const row of createAsyncGeneratorFromCursor<{
    url_id: string
    crawl_id: string
    order_index: number
    markdown: string
    gemini_embedding_2_content_sha256: Buffer
  }>(query, [scan.upperId, scan.afterId, options.cursor?.afterOrderIndex ?? null], {
    batchSize: scan.limits.batchSize,
    maxRows: scan.limits.maxRows,
    onComplete: scan.complete,
  })) {
    const compositeId = createCrawlChunkEntityId(row.crawl_id, row.order_index)

    yield {
      id: compositeId,
      content: row.markdown,
      content_sha256: row.gemini_embedding_2_content_sha256,
      url_id: row.url_id,
      crawl_id: row.crawl_id,
      order_index: row.order_index,
    }
  }
}

export async function applyCrawlChunkBatchUpdates(filePath: string): Promise<string[]> {
  await using query = await beginTransaction()

  await query(
    `/* applyCrawlChunkBatchUpdates */ CREATE TEMP TABLE temp_crawl_chunk_updates (
        crawl_id UUID NOT NULL,
        order_index INT NOT NULL,
        content_sha256 BYTEA NOT NULL,
        embedding halfvec(1536) NOT NULL,
        input_token_count INT
      ) ON COMMIT DROP`,
  )

  const copyStream = query.client.query(
    copyFrom(
      `COPY temp_crawl_chunk_updates (crawl_id, order_index, content_sha256, embedding, input_token_count) FROM STDIN WITH (FORMAT BINARY)`,
    ),
  )
  await pipeline(createReadStream(filePath), copyStream)

  await query(
    `/* applyCrawlChunkBatchUpdates */ INSERT INTO ${EMBEDDINGS_TABLE} (content_sha256, embedding, input_token_count)
      SELECT DISTINCT ON (content_sha256) content_sha256, embedding, input_token_count
      FROM temp_crawl_chunk_updates
      ORDER BY content_sha256, input_token_count NULLS LAST
      ON CONFLICT (content_sha256) DO UPDATE
        SET input_token_count = EXCLUDED.input_token_count
        WHERE ${EMBEDDINGS_TABLE}.input_token_count IS NULL
          AND EXCLUDED.input_token_count IS NOT NULL`,
  )

  const { rows } = await query<{ crawl_id: string; order_index: number; hash: string }>(
    `/* applyCrawlChunkBatchUpdates metadata */ SELECT crawl_id, order_index, encode(content_sha256, 'hex') AS hash FROM temp_crawl_chunk_updates`,
  )
  const crawlIds = [...new Set(rows.map(row => row.crawl_id))]
  const orderIndexes = [...new Set(rows.map(row => row.order_index))]

  await query(
    `/* applyCrawlChunkBatchUpdates */ UPDATE crawl_chunks
      SET gemini_embedding_2_input_sha256 = u.content_sha256,
        gemini_embedding_2_embedding = cache.embedding,
        gemini_embedding_2_embedding_created_at = NOW(),
        gemini_embedding_2_input_token_count = cache.input_token_count
      FROM temp_crawl_chunk_updates u
      JOIN ${EMBEDDINGS_TABLE} cache ON cache.content_sha256 = u.content_sha256
      WHERE crawl_chunks.crawl_id = ANY($1::uuid[])
        AND crawl_chunks.order_index = ANY($2::int[])
        AND crawl_chunks.crawl_id = u.crawl_id
        AND crawl_chunks.order_index = u.order_index
        AND crawl_chunks.gemini_embedding_2_content_sha256 = u.content_sha256`,
    [crawlIds, orderIndexes],
  )

  await query.commit()
  await addEmbeddingHashesToBloomFilter(rows.map(row => row.hash))
  return crawlIds
}
