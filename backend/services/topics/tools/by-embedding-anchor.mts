import { getEmbeddingThreshold } from '@services/embeddings/thresholds'
import {
  HNSW_SEARCH_DEFAULT_SETTINGS,
  read,
  readWithHnswSettings,
  type QueryExecutor,
} from '@data-stores/psql'
import { buildSemanticNearestCte } from '@modules/search-utils'
import sql, { type SQLStatement } from 'sql-template-strings'
import { getTopicsWorkLimit, TOOLS_SEMANTIC_TOPIC_CANDIDATE_MAX } from '../work-limits.mts'

export async function executeTopicEmbeddingAnchorSearch(
  statement: SQLStatement,
  anchorCte: 'similar_post_embedding' | 'similar_rss_feed_item_embedding',
  limit: number,
  query: QueryExecutor = read,
): Promise<{ id: string; name: string }[]> {
  const safeLimit = Math.min(Math.max(1, limit), 25)
  statement.append(sql`, `).append(
    buildSemanticNearestCte({
      selectColumns: ['t.id', 't.name'],
      from: 'topics t',
      embeddingColumn: 't.gemini_embedding_2_embedding',
      whereClauses: ['t.deleted_at IS NULL', 't.merged_into_topic_id IS NULL'],
      candidateLimit: getTopicsWorkLimit('tools_semantic_topic_candidate_limit'),
      maxCandidateLimit: TOOLS_SEMANTIC_TOPIC_CANDIDATE_MAX,
      lateralAnchor: {
        cte: anchorCte,
        outerSelectColumns: ['nearest.id', 'nearest.name'],
      },
    }),
  ).append(sql`
      SELECT id, name
      FROM semantic_nearest
      WHERE embedding_distance < ${getEmbeddingThreshold('topic_distance')}
      ORDER BY embedding_distance, id
      LIMIT ${safeLimit}
    `)

  const { rows } = await readWithHnswSettings<{ id: string; name: string }>(
    statement,
    HNSW_SEARCH_DEFAULT_SETTINGS,
    query,
  )

  return rows.map(row => ({
    id: row.id,
    name: row.name,
  }))
}
