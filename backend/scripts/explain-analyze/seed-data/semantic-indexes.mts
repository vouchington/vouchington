import { beginTransaction } from '@data-stores/psql'

export const SEMANTIC_HNSW_INDEXES = {
  posts: { name: 'idx_posts__gemini_embedding_2_embedding', table: 'posts' },
  topics: { name: 'idx_topics__gemini_embedding_2_embedding', table: 'topics' },
  rssFeedItems: {
    name: 'idx_rss_feed_items__gemini_embedding_2_embedding',
    table: 'rss_feed_items',
  },
} as const

/**
 * Build each dropped HNSW index once, after the initial heap VACUUM, so dead seed-update versions
 * never require graph cleanup and VACUUM never walks a graph. Per-tuple graph inserts are far
 * slower than a bulk build. The builds share no rows, so they run on separate connections.
 * Parallel workers are disabled because their shared-memory segment exceeds the CI Postgres
 * container's /dev/shm.
 */
export async function buildSemanticIndexes(): Promise<void> {
  await Promise.all(
    [
      SEMANTIC_HNSW_INDEXES.posts,
      SEMANTIC_HNSW_INDEXES.topics,
      SEMANTIC_HNSW_INDEXES.rssFeedItems,
    ].map(async ({ name, table }) => {
      await using transaction = await beginTransaction()
      await transaction(`/* buildSemanticIndexes */ SET LOCAL maintenance_work_mem = '512MB'`)
      await transaction(`/* buildSemanticIndexes */ SET LOCAL max_parallel_maintenance_workers = 0`)
      await transaction(
        `/* buildSemanticIndexes */ CREATE INDEX ${name}
         ON ${table} USING hnsw (gemini_embedding_2_embedding halfvec_cosine_ops)
         WHERE gemini_embedding_2_embedding IS NOT NULL`,
      )
      await transaction.commit()
    }),
  )
}
