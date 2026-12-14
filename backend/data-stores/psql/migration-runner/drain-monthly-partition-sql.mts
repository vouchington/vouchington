function buildCrawlPointerClearStatement(
  annotation: string,
  table: string,
  column: string,
  keyColumns: readonly string[],
  partition: string,
): string {
  const selectKeys = keyColumns.map(key => `ref.${key}`).join(', ')
  const batchKeys = keyColumns.join(', ')
  const joinKeys = keyColumns.map(key => `ref.${key} = batch.${key}`).join(' AND ')
  return `/* ${annotation} */
  WITH scanned AS (
    SELECT ${selectKeys}
    FROM ${table} AS ref
    JOIN ${partition} AS crawl ON crawl.id = ref.${column}
    WHERE ref.${column} >= $1::uuid
      AND ref.${column} < $2::uuid
      AND ref.${column} IS NOT NULL
      AND crawl.completed_at IS NOT NULL
      AND NOT crawl.has_pending_embeddings
    ORDER BY ref.${column}, ${selectKeys}
    LIMIT ($3::int + 1)
  ),
  batch AS (SELECT ${batchKeys} FROM scanned LIMIT $3::int),
  mutated AS (
    UPDATE ${table} AS ref
    SET ${column} = NULL
    FROM batch
    WHERE ${joinKeys}
      AND ref.${column} >= $1::uuid
      AND ref.${column} < $2::uuid
    RETURNING 1
  )
  SELECT (SELECT count(*) > $3::int FROM scanned) AS has_more,
         (SELECT count(*)::int FROM mutated) AS affected`
}

const CRAWL_POINTER_CLEAR_TARGETS = [
  [
    'drainMonthlyPartitionReferences:clearBatchCrawls',
    'gemini_embedding_batches',
    'crawl_id',
    ['id'],
  ],
  [
    'drainMonthlyPartitionReferences:clearReferralCrawls',
    'user_referral_program_links',
    'last_crawl_id',
    ['id'],
  ],
  [
    'drainMonthlyPartitionReferences:clearImportDiscoveryCrawls',
    'user_rss_feed_import_row_discoveries',
    'crawl_id',
    ['import_row_id', 'discovery_url_id'],
  ],
] as const

export const MAX_DRAIN_STATEMENTS_PER_TABLE = CRAWL_POINTER_CLEAR_TARGETS.length + 1

export function buildDrainStatements(
  table: 'crawl_chunks' | 'crawls',
  partition: string,
): string[] {
  if (table === 'crawl_chunks') {
    return [
      `/* drainMonthlyPartitionReferences:deleteChunkBatchEntities */
      WITH scanned AS (
        SELECT entity.ctid
        FROM gemini_embedding_batch_entities AS entity
        JOIN ${partition} AS chunk
          ON chunk.crawl_id = entity.crawl_id AND chunk.order_index = entity.crawl_order_index
        WHERE entity.crawl_id >= $1::uuid AND entity.crawl_id < $2::uuid
          AND entity.crawl_id IS NOT NULL AND entity.crawl_order_index IS NOT NULL
          AND chunk.gemini_embedding_2_embedding_created_at IS NOT NULL
        ORDER BY entity.crawl_id, entity.crawl_order_index LIMIT ($3::int + 1)
      ),
      batch AS (SELECT ctid FROM scanned LIMIT $3::int),
      mutated AS (
        DELETE FROM gemini_embedding_batch_entities AS entity USING batch
        WHERE entity.ctid = batch.ctid RETURNING 1
      )
      SELECT (SELECT count(*) > $3::int FROM scanned) AS has_more,
             (SELECT count(*)::int FROM mutated) AS affected`,
    ]
  }
  return [
    ...CRAWL_POINTER_CLEAR_TARGETS.map(([annotation, refTable, column, keyColumns]) =>
      buildCrawlPointerClearStatement(annotation, refTable, column, keyColumns, partition),
    ),
    `/* drainMonthlyPartitionReferences:deleteCrawlChunks */
    WITH scanned AS (
      SELECT chunk.crawl_id, chunk.order_index
      FROM crawl_chunks AS chunk
      JOIN ${partition} AS crawl ON crawl.id = chunk.crawl_id
      WHERE chunk.crawl_id >= $1::uuid AND chunk.crawl_id < $2::uuid
        AND chunk.gemini_embedding_2_embedding_created_at IS NOT NULL
        AND crawl.completed_at IS NOT NULL AND NOT crawl.has_pending_embeddings
      ORDER BY chunk.crawl_id, chunk.order_index LIMIT ($3::int + 1)
    ),
    batch AS (SELECT crawl_id, order_index FROM scanned LIMIT $3::int),
    mutated AS (
      DELETE FROM crawl_chunks AS chunk USING batch
      WHERE chunk.crawl_id = batch.crawl_id AND chunk.order_index = batch.order_index
        AND chunk.gemini_embedding_2_embedding_created_at IS NOT NULL
      RETURNING 1
    )
    SELECT (SELECT count(*) > $3::int FROM scanned) AS has_more,
           (SELECT count(*)::int FROM mutated) AS affected`,
  ]
}
