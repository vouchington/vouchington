import { clampLimit } from '@services/pagination'
/**
 * RSS feed item search sorted by published_at.
 * Supports optional text search via the `text_search_query` option.
 * When `semantic_search_query` is provided, delegates to searchRssFeedItemsBySemantic
 * for embedding-ranked results with relevance cursor pagination.
 */
import { read, withPrimaryReads, type QueryOptions } from '@data-stores/psql'
import type { RssFeedItemsResult } from './types.mts'

import sql from 'sql-template-strings'
import {
  buildRssFeedItemSearchPageInfo,
  getRssFeedItemSearchCursor,
  getRssFeedItemSearchCursorScope,
} from './search-cursor.mts'
import type { PageInfo } from '@voucha/types/pagination'
import { buildRssFeedItemFilters, buildRssSearchWindowFilters } from './search-filters.mts'
import { appendWhereClauses } from './search-filter-sql.mts'
import { andStoryMemberEligibility } from '@modules/feed-query-builders/story-member-eligibility-sql'
import { storyMemberRankedAboveSql } from '@modules/feed-query-builders/story-member-ranked-above-sql'
import { storyOfficialItemIdSql } from '@modules/feed-query-builders/story-official-item-sql'
import { searchRssFeedItemsBySemantic } from './search-semantic.mts'
import type { SearchRssFeedItemsOptions } from './search-types.mts'
import { getEntityRelationsWorkLimit } from '@services/entity-relations/work-limits'
import { appendRssFeedItemsPageClauses, appendUnreadPageClauses } from './search-page-sql.mts'
export type { SearchRssFeedItemsOptions } from './search-types.mts'

type RecencySearchRow = {
  id: string
  published_at: Date
  cursor_published_at: string
  story_id: string | null
  has_next_page: boolean
  raw_end_id?: string | null
  raw_end_published_at?: string | null
}

export async function searchRssFeedItems(
  options: SearchRssFeedItemsOptions = {},
  queryOptions: QueryOptions = {},
): Promise<{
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
  const unreadViewer = options.read === false ? options.currentUserId : undefined
  const unreadCandidateLimit = getEntityRelationsWorkLimit('unread_candidate_limit')
  const { filters, discovery } = buildRssSearchWindowFilters(
    unreadViewer ? { ...options, read: undefined, after: undefined } : options,
    unreadViewer ? 'unread' : 'recency',
  )
  if (!unreadViewer) filters.push(...discovery)
  if (unreadViewer && options.after) {
    const cursor = getRssFeedItemSearchCursor(options)!
    filters.push(sql`(rss_feed_items.published_at, rss_feed_items.id)
      < (${cursor.timestamp}::timestamptz, ${cursor.id}::uuid)`)
  }
  const query = sql`/* searchRssFeedItems */ WITH `
  query.append(
    unreadViewer
      ? sql`raw_rss_feed_items AS MATERIALIZED (`
      : sql`eligible_rss_feed_items AS NOT MATERIALIZED (`,
  )
  query.append(sql`
      SELECT
        rss_feed_items.id,
        rss_feed_items.published_at`)
  if (!unreadViewer)
    query.append(sql`,
        rss_feed_items.story_id,
        COALESCE(rss_feed_items.votes_score_sort, 0) AS story_rank_score,
        rss_feed_items.votes_score_net`)
  query.append(sql` FROM rss_feed_items`)
  appendWhereClauses(query, filters)
  if (unreadViewer) {
    query.append(sql`
      ORDER BY rss_feed_items.published_at DESC, rss_feed_items.id DESC
      LIMIT ${unreadCandidateLimit + 1}
    ),
    unread_candidate_window AS MATERIALIZED (
      SELECT * FROM raw_rss_feed_items ORDER BY published_at DESC, id DESC
      LIMIT ${unreadCandidateLimit}
    ),
    read_candidates AS MATERIALIZED (
      SELECT object_id FROM relation__user__read__rss_feed_item
      WHERE subject_id = ${unreadViewer}::uuid AND deleted_at IS NULL
        AND object_id = ANY(ARRAY(SELECT id FROM unread_candidate_window))
    ),
    unread_survivors AS MATERIALIZED (
      SELECT * FROM unread_candidate_window
      WHERE id NOT IN (SELECT object_id FROM read_candidates)
      ORDER BY published_at DESC, id DESC
    ),
    sourced_keys AS MATERIALIZED (
      SELECT * FROM unread_survivors WHERE id IN (
        SELECT rss_feed_item_id FROM rss_feed_item_sources
        WHERE rss_feed_item_id = ANY(ARRAY(SELECT id FROM unread_survivors))
      ) ORDER BY published_at DESC, id DESC
    ),
    visible_keys AS MATERIALIZED (
      SELECT * FROM sourced_keys rss_feed_items`)
    appendWhereClauses(query, discovery)
    query.append(sql` ORDER BY published_at DESC, id DESC
    ),
    eligible_rss_feed_items AS (
      SELECT keys.id, keys.published_at, item.story_id, item.story_rank_score, item.votes_score_net
      FROM visible_keys keys CROSS JOIN LATERAL (
        SELECT story_id, COALESCE(votes_score_sort, 0) AS story_rank_score, votes_score_net
        FROM rss_feed_items WHERE id = keys.id LIMIT 1
      ) item`)
  }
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
  if (unreadViewer) appendUnreadPageClauses(query, safeLimit, unreadCandidateLimit)
  else appendRssFeedItemsPageClauses(query, safeLimit)

  const readPage = () => read<RecencySearchRow>(query, queryOptions)
  const { rows: pageRows } = await (unreadViewer ? withPrimaryReads(readPage) : readPage())
  const first = pageRows[0]
  const rawEnd =
    first?.raw_end_id && first.raw_end_published_at
      ? { id: first.raw_end_id, cursor_published_at: first.raw_end_published_at }
      : undefined
  // An empty unread window still returns one row carrying its continuation.
  const rows = pageRows.filter(row => row.id)
  const hasMoreMatches = first?.has_next_page ?? false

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
      hasMoreMatches || !!rawEnd,
      getRssFeedItemSearchCursorScope(options),
      hasMoreMatches ? undefined : rawEnd,
    ),
  }
}
