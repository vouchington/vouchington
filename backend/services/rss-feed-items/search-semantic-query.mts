import { getEmbeddingThreshold } from '@services/embeddings/thresholds'
import {
  HNSW_SEARCH_DEFAULT_SETTINGS,
  read,
  readWithHnswSettings,
  type QueryExecutor,
} from '@data-stores/psql'
import {
  buildEmbeddingCtes,
  buildSemanticDistanceScore,
  buildSemanticNearestCte,
} from '@modules/search-utils'
import pgvector from 'pgvector/pg'
import sql, { type SQLStatement } from 'sql-template-strings'
import { appendWhereClauses } from './search-filter-sql.mts'
import type { SemanticRssFeedItemCursor } from './search-semantic-cursor.mts'
import { buildRssFeedItemRelevanceScoreExpression } from './tools/search-relevance-score.mts'
import { getRssFeedItemsWorkLimit, rssFeedItemsWorkMaxValues } from './work-limits.mts'

export type SemanticRssFeedItemRow = {
  id: string
  published_at: Date
  story_id: string | null
  ranking_score: number
  cursor_published_at: string
}

export function getSemanticRssHnswSettings() {
  return {
    ...HNSW_SEARCH_DEFAULT_SETTINGS,
    'hnsw.max_scan_tuples': String(getRssFeedItemsWorkLimit('semantic_rss_item_max_scan_tuples')),
  }
}

function appendUnscopedCandidates(query: SQLStatement, baseFilters: SQLStatement[]): void {
  // Keep the relaxed scan's candidate set independent of the page cursor so that ranking
  // and story winners are consistent across pages of the same set.
  query.append(sql`, `).append(
    buildSemanticNearestCte({
      selectColumns: [
        'rss_feed_items.id',
        'rss_feed_items.published_at',
        'rss_feed_items.story_id',
      ],
      from: 'rss_feed_items',
      embeddingColumn: 'rss_feed_items.gemini_embedding_2_embedding',
      whereClauses: [
        ...baseFilters,
        sql`(rss_feed_items.gemini_embedding_2_embedding <=> semantic_search_embedding.embedding) < ${getEmbeddingThreshold('search_distance')}`,
      ],
      candidateLimit: getRssFeedItemsWorkLimit('semantic_rss_item_candidate_limit'),
      maxCandidateLimit: rssFeedItemsWorkMaxValues.semantic_rss_item_candidate_limit,
    }),
  ).append(sql`, semantic_candidates AS (
      SELECT
        id,
        published_at,
        story_id,
        `)
  query.append(buildSemanticDistanceScore('embedding_distance')).append(sql` AS ranking_score
      FROM semantic_nearest`)
}

function appendFeedScopedCandidates(query: SQLStatement, baseFilters: SQLStatement[]): void {
  query.append(sql`, semantic_candidates AS (
      SELECT
      rss_feed_items.id,
      rss_feed_items.published_at,
      rss_feed_items.story_id,
      `)
  query.append(
    buildRssFeedItemRelevanceScoreExpression({
      hasSemanticSearch: true,
      hasSimilarPostSearch: false,
      hasSimilarTopicSearch: false,
      hasSimilarRssFeedItemSearch: false,
    }),
  )
  query.append(sql` AS ranking_score
    FROM rss_feed_items
    CROSS JOIN semantic_search_embedding`)
  appendWhereClauses(query, [
    ...baseFilters,
    sql`rss_feed_items.gemini_embedding_2_embedding IS NOT NULL`,
    sql`(rss_feed_items.gemini_embedding_2_embedding <=> semantic_search_embedding.embedding) < ${getEmbeddingThreshold('search_distance')}`,
  ])
}

export function buildSemanticRssSearchQuery(options: {
  embedding: number[]
  baseFilters: SQLStatement[]
  isUnscoped: boolean
  cursor: SemanticRssFeedItemCursor | null
  safeLimit: number
}): SQLStatement {
  const embeddingCtes = buildEmbeddingCtes({
    semanticSearchEmbeddingVector: pgvector.toSql(options.embedding) ?? undefined,
  })
  const query = sql`\n    WITH `
  embeddingCtes.forEach((cte, index) => {
    if (index > 0) query.append(sql`, `)
    query.append(cte)
  })
  if (options.isUnscoped) appendUnscopedCandidates(query, options.baseFilters)
  else appendFeedScopedCandidates(query, options.baseFilters)
  query.append(sql`
    ), deduped_semantic_candidates AS (
      SELECT
        id,
        published_at,
        story_id,
        ranking_score,
        ROW_NUMBER() OVER (
          PARTITION BY COALESCE(story_id, id)
          ORDER BY ranking_score DESC, published_at DESC, id DESC
        ) AS story_rn
      FROM semantic_candidates
    )
    SELECT id, published_at, story_id, ranking_score,
      to_char(
        published_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) AS cursor_published_at
    FROM deduped_semantic_candidates
    WHERE story_rn = 1`)
  if (options.cursor) {
    query.append(sql`
      AND (ranking_score, published_at, id) < (
        ${options.cursor.ranking_score},
        ${options.cursor.published_at}::timestamptz,
        ${options.cursor.id}::uuid
      )`)
  }
  return query.append(sql`
    ORDER BY ranking_score DESC, published_at DESC, id DESC
    LIMIT ${options.safeLimit + 1}`)
}

export async function executeSemanticRssQuery(
  body: SQLStatement,
  isUnscoped: boolean,
  executor: QueryExecutor = read,
): Promise<SemanticRssFeedItemRow[]> {
  if (!isUnscoped) {
    const query = sql`/* searchRssFeedItemsBySemantic */`.append(body)
    return (await executor<SemanticRssFeedItemRow>(query)).rows
  }
  return (
    await readWithHnswSettings<SemanticRssFeedItemRow>(
      sql`/* searchRssFeedItemsBySemantic */`.append(body),
      getSemanticRssHnswSettings(),
      executor,
    )
  ).rows
}
