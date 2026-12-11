import { assertNever } from '@modules/utils/assert-never'
import type { BasicUser } from '@services/users/types'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { PostSearchOptions, PostSearchSort } from './types.mts'
import {
  detectSearchSort,
  hasSemanticSearch as hasSemanticSearchFn,
  hasTextSearch as hasTextSearchFn,
} from '@modules/search-utils'
import { buildPostRankingScoreExpression } from './query-builder-utils.mts'
import { appendCtes, buildPostSearchCtes } from './query-builder/ctes.mts'
import { appendPostSearchOrderAndLimit } from './query-builder/order-and-limit.mts'
import { appendPostSearchSelectAndJoins } from './query-builder/select-and-joins.mts'
import { appendPostSearchWhereClause } from './query-builder/where-clause.mts'
import { buildSemanticPostCandidates } from './query-builder/semantic-candidates.mts'
import { getTopicWalkRowCap, usesCappedTopicWalk } from './query-builder/topic-walk.mts'

export function buildPostSearchQuery(
  currentUser?: BasicUser,
  requestedOptions: PostSearchOptions = {},
): SQLStatement {
  const { body, inspectedTail } = buildPostSearchQueryBody(currentUser, requestedOptions)
  return inspectedTail
    ? sql`/* buildTopicWalkTailQuery */\n  `.append(body)
    : sql`/* buildPostSearchQuery */\n  `.append(body)
}

export function buildPostSearchQueryBody(
  currentUser?: BasicUser,
  requestedOptions: PostSearchOptions = {},
): { body: SQLStatement; inspectedTail: boolean } {
  const decisionInstant = requestedOptions.time_range_as_of ?? new Date()
  const { omitLimit = false, omitOrderBy = false, semanticSearchEmbedding } = requestedOptions
  const hasTextSearch = hasTextSearchFn(requestedOptions)
  const hasSemanticSearch =
    hasSemanticSearchFn(requestedOptions) && semanticSearchEmbedding !== undefined
  const rawSort = detectSearchSort(requestedOptions)
  const sort = rawSort === 'following_new' && !currentUser ? 'new' : rawSort
  const capped = usesCappedTopicWalk(requestedOptions, sort)
  const inspectedTail = capped && requestedOptions.inspectedTail === true
  const limit = capped ? getTopicWalkRowCap() : requestedOptions.limit
  const rankingScoreExpression = buildPostRankingScoreExpression({
    hasTextSearch,
    hasSemanticSearch,
  })
  const followingRankExpression =
    requestedOptions.following_phase === 'followed'
      ? sql`1`
      : requestedOptions.following_phase === 'other'
        ? sql`0`
        : sort === 'following_new' && currentUser
          ? sql`CASE WHEN viewer_following.object_id IS NULL THEN 0 ELSE 1 END`
          : null
  const query = sql``

  const ctes = buildPostSearchCtes({
    ...requestedOptions,
    hasSemanticSearch,
    hasTextSearch,
  })
  if (hasSemanticSearch)
    ctes.push(
      buildSemanticPostCandidates(currentUser, requestedOptions, hasTextSearch, decisionInstant),
    )
  appendCtes(query, ctes)
  // Community lists keep the checked candidate_posts name: one sort-key walk, then the page.
  const candidateWalk = requestedOptions.community_id !== undefined || capped
  if (candidateWalk) {
    query.append(
      ctes.length > 0
        ? sql`,\n candidate_posts AS NOT MATERIALIZED (`
        : sql`WITH candidate_posts AS NOT MATERIALIZED (`,
    )
  }
  appendPostSearchSelectAndJoins(query, {
    decisionInstant,
    useSemanticCandidates: hasSemanticSearch,
    currentUser,
    followingRankExpression,
    hasSemanticSearch,
    hasTextSearch,
    inspectedTail,
    options: requestedOptions,
    rankingScoreExpression,
    sort,
  })
  const whereArgs = {
    decisionInstant,
    currentUser,
    followingRankExpression,
    hasSemanticSearch,
    hasTextSearch,
    options: requestedOptions,
    rankingScoreExpression,
    sort,
  }
  // A capped walk reads only the sort key and cursor; eligibility and membership run per row outside.
  appendPostSearchWhereClause(query, { ...whereArgs, paginationOnly: capped })
  appendPostSearchOrderAndLimit(query, {
    followingRankExpression,
    hasSemanticSearch,
    hasTextSearch,
    limit,
    omitLimit,
    omitOrderBy,
    // A phase walk has a constant rank, so its order is the id key alone.
    sort: requestedOptions.following_phase === undefined ? sort : 'new',
  })
  if (candidateWalk) {
    appendCommunityCandidatePage(query, {
      outerPage: capped
        ? {
            tail: inspectedTail,
            limit: requestedOptions.limit ?? 100,
            appendWhere: () =>
              appendPostSearchWhereClause(query, {
                ...whereArgs,
                paginationOnly: false,
                options: { ...requestedOptions, topicMembershipColumn: 'candidate_posts.id' },
              }),
          }
        : null,
      followingRankExpression,
      hasSemanticSearch,
      hasTextSearch,
      ranking: rankingScoreExpression !== null,
      sort,
    })
  }

  return { body: query, inspectedTail }
}

function appendCommunityCandidatePage(
  query: SQLStatement,
  {
    outerPage,
    followingRankExpression,
    hasSemanticSearch,
    hasTextSearch,
    ranking,
    sort,
  }: {
    outerPage: { tail: boolean; limit: number; appendWhere: () => void } | null
    followingRankExpression: SQLStatement | null
    hasSemanticSearch: boolean
    hasTextSearch: boolean
    ranking: boolean
    sort: PostSearchSort
  },
): void {
  query.append(sql`)
    SELECT
      candidate_posts.id`)
  if (!outerPage?.tail) query.append(sql`,\n      candidate_posts.post_type`)
  if (ranking) query.append(sql`,\n      candidate_posts.ranking_score`)
  if (followingRankExpression) query.append(sql`,\n      candidate_posts.following_rank`)
  query.append(communitySortColumns(sort, outerPage?.tail === true))
  // The tail only counts when the walk filled its cap; a shorter walk reached the end.
  if (outerPage?.tail) query.append(sql`,\n      count(*) OVER () AS walk_rows`)
  query.append(sql`
    FROM candidate_posts`)
  if (outerPage && !outerPage.tail) {
    query.append(sql`\n    JOIN posts ON posts.id = candidate_posts.id`)
    outerPage.appendWhere()
  }
  // The tail is the last row the walk inspected: the far end of its ordered rows.
  appendPostSearchOrderAndLimit(query, {
    followingRankExpression,
    hasSemanticSearch,
    hasTextSearch,
    limit: outerPage?.tail ? 1 : outerPage?.limit,
    omitLimit: outerPage === null,
    omitOrderBy: false,
    sort,
    idRelation: 'candidate_posts',
    outputColumns: true,
    reverse: outerPage?.tail === true,
  })
}

function communitySortColumns(sort: PostSearchSort, inspectedTail: boolean): SQLStatement {
  switch (sort) {
    case 'best':
      return sql`,\n      candidate_posts.vote_score`
    case 'hot':
      return sql`,\n      candidate_posts.hot_score`
    case 'trending':
      return inspectedTail
        ? sql`,\n      candidate_posts.hot_score`
        : sql`,\n      candidate_posts.hot_score,\n      candidate_posts.trending_score`
    case 'new':
    case 'following_new':
    case 'relevance':
      return sql``
    default:
      return assertNever(sort, 'Unknown post search sort')
  }
}
