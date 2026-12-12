import { getEmbeddingThreshold } from '@services/embeddings/thresholds'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import assert from 'node:assert/strict'
import pgvector from 'pgvector/pg'
import { RSS_FEED_ITEM_SEED_COUNT, SEMANTIC_RSS_SEARCH_EMBEDDING, seedUuid } from './common.mts'
import { SEMANTIC_HNSW_INDEXES } from './semantic-indexes.mts'

const SEMANTIC_STORY_START_INDEX = 192
const SEMANTIC_COHORT_COUNT = 256
const SEMANTIC_STORY_PAIR_COUNT = 32
const SEMANTIC_NEAR_ITEM_COUNT = 1_250
const UNLINKED_STORY_COUNT = 1002
export const SEMANTIC_RSS_STORY_MEMBER_COUNT = SEMANTIC_STORY_PAIR_COUNT * 2

/**
 * Attaches deterministic vectors across the full seeded RSS corpus (25k items) so unscoped
 * semantic search exercises the HNSW index at realistic capacity. The first 256 rows preserve the
 * deterministic story cohort (192 standalone + 32 story pairs). Vectors span a continuous arc
 * from the query vector, with roughly 5% below the 0.75 cosine distance cutoff. A separate tight
 * cluster can be missed by the bounded HNSW traversal (#7392).
 * The HNSW index is dropped here and rebuilt once by `buildSemanticIndexes` after seed heap maintenance.
 */
export async function seedSemanticRssFeedItems(): Promise<void> {
  console.log(`Seeding ${RSS_FEED_ITEM_SEED_COUNT} semantic RSS feed items...`)
  {
    await using transaction = await beginTransaction()
    await seedSemanticStories(transaction)
    await attachSemanticVectorsAndStories(transaction)

    await transaction.commit()
  }
}

async function seedSemanticStories(query: TransactionQuery): Promise<void> {
  const values: unknown[] = []
  const rows: string[] = []
  for (let index = 0; index < SEMANTIC_STORY_PAIR_COUNT; index++) {
    values.push(seedUuid(100_000 + index, '17'), `Seed semantic story ${index}`)
    const base = values.length - 1
    rows.push(`($${base}::uuid, $${base + 1}::text)`)
  }
  // Keep point and relation lookups selective against a representative story corpus.
  // These stories intentionally have no post, RSS item, or official-item links.
  for (let index = 0; index < UNLINKED_STORY_COUNT; index++) {
    values.push(seedUuid(300_000 + index, '17'), `Seed unlinked story ${index}`)
    const base = values.length - 1
    rows.push(`($${base}::uuid, $${base + 1}::text)`)
  }
  await query(
    `/* seedExplainData */ INSERT INTO stories (id, title)
     VALUES ${rows.join(', ')} ON CONFLICT (id) DO NOTHING`,
    values,
  )
}

async function attachSemanticVectorsAndStories(query: TransactionQuery): Promise<void> {
  await query(`/* seedExplainData */ DROP INDEX ${SEMANTIC_HNSW_INDEXES.rssFeedItems.name}`)
  const { rows } = await query<{
    embedded_count: number
    match_count: number
    max_distance_step: number
  }>(
    `/* seedExplainData */ WITH semantic_items AS (
       SELECT ids.id, row_number() OVER (ORDER BY ids.id)::int - 1 AS row_index
       FROM rss_feed_item_guids ids
       WHERE ids.guid LIKE 'seed-item-guid-%'
       ORDER BY ids.id
       LIMIT $1
     ), semantic_stories AS (
       SELECT id, row_number() OVER (ORDER BY id)::int - 1 AS story_index
       FROM stories
       WHERE id >= $2::uuid AND id < $3::uuid
     ), arc AS (
       SELECT id, row_index,
         CASE
           WHEN row_index < $6 THEN 1.32 * row_index / $6
           ELSE 1.32 + 1.48 * (row_index - $6) / ($1 - $6)
         END AS angle
       FROM semantic_items
     ), updated AS (
       UPDATE rss_feed_items items
       SET gemini_embedding_2_embedding = (
         ARRAY[cos(arc.angle)::real, sin(arc.angle)::real]
         || array_fill(0::real, ARRAY[1534])
       )::halfvec(1536),
       story_id = semantic_stories.id
       FROM arc
       LEFT JOIN semantic_stories
         ON semantic_stories.story_index = (arc.row_index - $5) / 2
        AND arc.row_index >= $5
        AND arc.row_index < $4
       WHERE items.id = arc.id
       RETURNING arc.row_index, items.gemini_embedding_2_embedding <=> $7::halfvec(1536) AS distance
     ), distance_steps AS (
       SELECT distance, abs(distance - lag(distance) OVER (ORDER BY row_index)) AS step
       FROM updated
     )
     SELECT count(distance)::int AS embedded_count,
            count(*) FILTER (WHERE distance < $8)::int AS match_count,
            max(step) AS max_distance_step
     FROM distance_steps`,
    [
      RSS_FEED_ITEM_SEED_COUNT,
      seedUuid(100_000, '17'),
      seedUuid(100_000 + SEMANTIC_STORY_PAIR_COUNT, '17'),
      SEMANTIC_COHORT_COUNT,
      SEMANTIC_STORY_START_INDEX,
      SEMANTIC_NEAR_ITEM_COUNT,
      pgvector.toSql(SEMANTIC_RSS_SEARCH_EMBEDDING),
      getEmbeddingThreshold('search_distance'),
    ],
  )
  const [shape] = rows
  assert(shape, 'Expected semantic RSS seed shape')
  assert.equal(
    shape.embedded_count,
    RSS_FEED_ITEM_SEED_COUNT,
    'Expected a vector for every seed item',
  )
  assert(
    Math.abs(shape.match_count - SEMANTIC_NEAR_ITEM_COUNT) <= 10,
    `Expected about ${SEMANTIC_NEAR_ITEM_COUNT} semantic RSS matches, got ${shape.match_count}`,
  )
  assert(
    shape.max_distance_step < 0.002,
    `Expected a continuous semantic RSS distance arc, largest step was ${shape.max_distance_step}`,
  )
}
