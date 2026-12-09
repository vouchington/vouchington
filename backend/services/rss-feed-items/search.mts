import { clampLimit } from '@services/pagination'
/**
 * RSS feed item search sorted by published_at.
 * Supports optional text search via the `text_search_query` option.
 * When `semantic_search_query` is provided, delegates to searchRssFeedItemsBySemantic
 * for embedding-ranked results with relevance cursor pagination.
 */
import { read } from '@data-stores/psql'
import type { RssFeedItemsResult } from './types.mts'

import sql, { type SQLStatement } from 'sql-template-strings'
import {
  buildRssFeedItemSearchPageInfo,
  getRssFeedItemSearchCursorScope,
} from './search-cursor.mts'
import type { PageInfo } from '@voucha/types/pagination'
import { buildRssFeedItemFilters, appendWhereClauses } from './search-filters.mts'
import { andStoryMemberEligibility } from '@modules/feed-query-builders/story-member-eligibility-sql'
import { storyMemberRankedAboveSql } from '@modules/feed-query-builders/story-member-ranked-above-sql'
import { storyOfficialItemIdSql } from '@modules/feed-query-builders/story-official-item-sql'
import { searchRssFeedItemsBySemantic } from './search-semantic.mts'
import type { SearchRssFeedItemsOptions } from './search-types.mts'
export type { SearchRssFeedItemsOptions } from './search-types.mts'

type RecencySearchRow = {
  id: string
  published_at: Date
  cursor_published_at: string
  story_id: string | null
  has_next_page: boolean
}

export async function searchRssFeedItems(options: SearchRssFeedItemsOptions = {}): Promise<{
  results: RssFeedItemsResult[]
  page_info: PageInfo
}> {
  if (options.semantic_search_query?.trim()) {
    // Semantic search ignores text search, but owns `after` with a relevance cursor.
    const { text_search_query: _text, ...rest } = options
    return searchRssFeedItemsBySemantic({
      ...rest,
      semantic_search_query: options.semantic_search_query,
      dependencies: options.dependencies,
    })
  }

  const { limit = 10 } = options
  const safeLimit = clampLimit(limit)
  const filters = buildRssFeedItemFilters(options)
  // A story filter leaves at most that story's members. Materializing them makes the planner read
  // them through the story index and sort at most the story size; left inlined, it can walk the
  // whole published_at index and filter, because it underestimates how few rows the dedupe keeps.
  const eligibleMaterialization = options.story_id ? 'MATERIALIZED' : 'NOT MATERIALIZED'
  const query = sql`/* searchRssFeedItems */
    WITH eligible_rss_feed_items AS `.append(eligibleMaterialization).append(sql` (
      SELECT
        rss_feed_items.id,
        rss_feed_items.published_at,
        rss_feed_items.story_id,
        COALESCE(rss_feed_items.votes_score_sort, 0) AS story_rank_score,
        rss_feed_items.votes_score_net
      FROM rss_feed_items
  `)
  appendWhereClauses(query, filters)
  query.append(sql`
    ),
    deduped_rss_feed_items AS (
      SELECT
        eligible_rss_feed_items.id,
        eligible_rss_feed_items.published_at,
        eligible_rss_feed_items.story_id
      FROM eligible_rss_feed_items
      LEFT JOIN LATERAL (
        SELECT `)
  // Search lists a story once, at its global winner among discoverable members: the official item,
  // then the most-voted member, then the highest id. Eligibility ignores the page cursor, so the
  // winner never depends on the page. Each row asks about itself only (is it the eligible official
  // item, and when there is none, does an eligible member rank above it), reading just the members
  // above it, so the work per row does not depend on how many rows the planner evaluates.
  const memberEligibility = andStoryMemberEligibility(
    buildRssFeedItemFilters({ ...options, after: undefined }),
  )
  const storyIdSql = sql`eligible_rss_feed_items.story_id`
  query.append(
    storyOfficialItemIdSql({ storyIdSql, memberAlias: 'rss_feed_items', memberEligibility }),
  )
  query.append(sql` AS official_id
        WHERE eligible_rss_feed_items.story_id IS NOT NULL
      ) official ON TRUE
      WHERE eligible_rss_feed_items.story_id IS NULL
        OR eligible_rss_feed_items.id = official.official_id
        OR (official.official_id IS NULL AND NOT `)
  query.append(
    storyMemberRankedAboveSql({
      storyIdSql,
      itemScoreSql: sql`eligible_rss_feed_items.story_rank_score`,
      itemIdSql: sql`eligible_rss_feed_items.id`,
      memberAlias: 'rss_feed_items',
      memberEligibility,
    }),
  )
  query.append(sql`)
    ),
    limited_rss_feed_items AS (
      SELECT deduped_rss_feed_items.*
      FROM deduped_rss_feed_items
  `)
  appendRssFeedItemsPageClauses(query, safeLimit)

  const { rows } = await read<RecencySearchRow>(query)
  const hasNextPage = rows.some(row => row.has_next_page)

  const results = rows.map(row => ({
    __entity_type: 'rss_feed_item' as const,
    id: row.id,
    published_at: row.published_at,
    story_id: row.story_id ?? null,
  }))

  return {
    results,
    page_info: buildRssFeedItemSearchPageInfo(
      rows.map(row => ({
        id: row.id,
        cursor_published_at: row.cursor_published_at,
      })),
      hasNextPage,
      getRssFeedItemSearchCursorScope(options),
    ),
  }
}

function appendRssFeedItemsPageClauses(query: SQLStatement, safeLimit: number) {
  query.append(sql`
      ORDER BY deduped_rss_feed_items.published_at DESC, deduped_rss_feed_items.id DESC
      LIMIT `)
  query.append(String(safeLimit + 1))
  query.append(sql`
    ),
    rss_feed_items_page_info AS (
      SELECT COUNT(*)::int > `)
  query.append(String(safeLimit))
  query.append(sql` AS has_next_page
      FROM limited_rss_feed_items
    )
    SELECT
      limited_rss_feed_items.id,
      limited_rss_feed_items.published_at,
      to_char(limited_rss_feed_items.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_published_at,
      limited_rss_feed_items.story_id,
      rss_feed_items_page_info.has_next_page
    FROM limited_rss_feed_items
    CROSS JOIN rss_feed_items_page_info
    ORDER BY limited_rss_feed_items.published_at DESC, limited_rss_feed_items.id DESC
    LIMIT `)
  query.append(String(safeLimit))
}
