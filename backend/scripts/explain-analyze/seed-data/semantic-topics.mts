import { beginTransaction } from '@data-stores/psql'
import { TOPIC_SEED_COUNT } from './common.mts'
import { SEMANTIC_HNSW_INDEXES } from './semantic-indexes.mts'

const SEMANTIC_NEAR_TOPIC_COUNT = 2_000

/**
 * Attaches deterministic vectors across the full seeded topic corpus (40k topics) so semantic
 * topic search exercises the HNSW index at realistic capacity. The vectors span a continuous
 * arc from the query vector. The first 2,000 rows span 1.32 radians, approximately the
 * 0.75 cosine distance cutoff. A separate tight cluster can be missed entirely by the
 * bounded HNSW traversal (#7324).
 * The HNSW index is dropped here and rebuilt once by `buildSemanticIndexes` after seed heap maintenance.
 */
export async function seedSemanticTopics(): Promise<void> {
  console.log(`Seeding ${TOPIC_SEED_COUNT} semantic topics...`)
  await using transaction = await beginTransaction()
  await transaction(`/* seedExplainData */ DROP INDEX ${SEMANTIC_HNSW_INDEXES.topics.name}`)
  await transaction(
    `/* seedExplainData */ WITH semantic_topics AS (
       SELECT id, row_number() OVER (ORDER BY id)::int - 1 AS row_index
       FROM topics
       WHERE slug LIKE 'seed-topic-%'
       ORDER BY id
       LIMIT $1
     ), topic_angles AS (
       SELECT id,
         CASE
           WHEN row_index < $2 THEN 1.32 * row_index / $2
           ELSE 1.32 + 1.48 * (row_index - $2) / ($1 - $2)
         END AS angle
       FROM semantic_topics
     )
     UPDATE topics
     SET gemini_embedding_2_embedding = (
       ARRAY[cos(topic_angles.angle)::real, sin(topic_angles.angle)::real]
       || array_fill(0::real, ARRAY[1534])
     )::halfvec(1536)
     FROM topic_angles
     WHERE topics.id = topic_angles.id`,
    [TOPIC_SEED_COUNT, SEMANTIC_NEAR_TOPIC_COUNT],
  )
  await transaction.commit()
}
