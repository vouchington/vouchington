import { assertNever } from '@modules/utils/assert-never'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { CommunitySortMode } from '../search-types.mts'
import type { CommunitySearchCursor } from './cursor.mts'

/** Keyset predicate, ORDER BY, and LIMIT for the candidate page of one community sort. */
export function communityCandidateSortTail(
  sort: CommunitySortMode,
  cursor: CommunitySearchCursor,
  limit: number,
  listedVirtual: boolean,
  visibility: SQLStatement = sql``,
  ranked = false,
): SQLStatement {
  const { cursorName, cursorId, cursorScore } = cursor
  const query = sql``
  if (cursorId !== undefined) {
    const boundary = cursorCondition(sort, cursorId, cursorName, cursorScore, visibility)
    query
      .append(' AND (')
      .append(ranked ? rankedBoundary(cursor.tier, boundary) : boundary)
      .append(')')
  }
  query.append(' ORDER BY ')
  if (ranked) query.append('relevance.tier, ')
  switch (sort) {
    case 'name':
      query.append('c.name ASC, c.id ASC')
      break
    case 'members':
      query.append('counts.member_count DESC, counts.community_id DESC')
      break
    case 'discovery':
      query.append('counts.discovery_score DESC, counts.community_id DESC')
      break
    case 'virtual_subscriptions':
      query.append('counts.virtual_subscription_count DESC, counts.community_id DESC')
      break
    case 'trending':
      query.append('trending.rank_score DESC, trending.id DESC')
      break
    default:
      return assertNever(sort, 'Unknown community sort')
  }
  return query.append(
    listedVirtual ? sql` LIMIT search_input.page_limit` : sql` LIMIT ${limit + 1}`,
  )
}

function rankedBoundary(tier: number | undefined, boundary: SQLStatement): SQLStatement {
  // No later tier exists after substring matches. Filter earlier tiers before probing scores.
  if (tier === 2) return sql`relevance.tier = 2 AND `.append(boundary)
  return sql`relevance.tier > ${tier} OR (relevance.tier = ${tier} AND `
    .append(boundary)
    .append(')')
}

function cursorCondition(
  sort: CommunitySortMode,
  cursorId: string,
  cursorName: string | undefined,
  cursorScore: number | undefined,
  visibility: SQLStatement,
): SQLStatement {
  switch (sort) {
    case 'name':
      return sql`(c.name, c.id) > (${cursorName}, ${cursorId})`
    case 'members':
      return sql`(counts.member_count, counts.community_id) < (${cursorScore}, ${cursorId})`
    case 'virtual_subscriptions':
      return sql`(counts.virtual_subscription_count, counts.community_id) < (${cursorScore}, ${cursorId})`
    // Keep the original public score across refreshes. Only the private boost is read live.
    case 'discovery':
      return sql`counts.community_id <> ${cursorId}
          AND (counts.discovery_score, counts.community_id) < (${cursorScore} + COALESCE((
            SELECT anchor.discovery_score - anchor.member_count FROM mv_community_search_counts anchor
            JOIN communities c ON c.id = anchor.community_id
            WHERE anchor.community_id = ${cursorId} AND c.deleted_at IS NULL`
        .append(visibility)
        .append(sql`), 0), ${cursorId})`)
    case 'trending':
      return sql`trending.id <> ${cursorId}
          AND (trending.rank_score, trending.id) < (${cursorScore} + COALESCE((
            SELECT anchor.rank_score - anchor.trending_score FROM mv_trending_communities anchor
            JOIN communities c ON c.id = anchor.id
            WHERE anchor.id = ${cursorId} AND c.deleted_at IS NULL`
        .append(visibility)
        .append(sql`), 0), ${cursorId})`)
    default:
      return assertNever(sort, 'Unknown community sort')
  }
}

/** Final ORDER BY over the selected candidate page. */
export function communitySelectedSortOrder(sort: CommunitySortMode, ranked = false): SQLStatement {
  const order = sql` ORDER BY `
  if (ranked) order.append('selected.tier, ')
  switch (sort) {
    case 'name':
      return order.append('selected.name ASC, selected.id ASC')
    case 'members':
      return order.append('selected.member_count DESC, selected.id DESC')
    case 'discovery':
      return order.append('selected.discovery_score DESC, selected.id DESC')
    case 'virtual_subscriptions':
      return order.append('selected.virtual_subscription_count DESC, selected.id DESC')
    case 'trending':
      return order.append('selected.rank_score DESC, selected.id DESC')
    default:
      return assertNever(sort, 'Unknown community sort')
  }
}
