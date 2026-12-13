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
): SQLStatement {
  const { cursorName, cursorId, cursorScore } = cursor
  // Keep the original public score across refreshes. Only the private boost is
  // read live. Exclude the anchor itself if it has fallen below the boundary.
  switch (sort) {
    case 'name':
      return cursorName !== undefined && cursorId !== undefined
        ? sql` AND (c.name, c.id) > (${cursorName}, ${cursorId})
    ORDER BY c.name ASC, c.id ASC
    LIMIT ${limit + 1}`
        : sql`
    ORDER BY c.name ASC, c.id ASC
    LIMIT ${limit + 1}`
    case 'members':
      return cursorScore !== undefined && cursorId !== undefined
        ? sql` AND (counts.member_count, counts.community_id) < (${cursorScore}, ${cursorId})
    ORDER BY counts.member_count DESC, counts.community_id DESC
    LIMIT ${limit + 1}`
        : sql`
    ORDER BY counts.member_count DESC, counts.community_id DESC
    LIMIT ${limit + 1}`
    case 'discovery':
      return cursorScore !== undefined && cursorId !== undefined
        ? sql` AND counts.community_id <> ${cursorId}
          AND (counts.discovery_score, counts.community_id) < (${cursorScore} + COALESCE((
            SELECT anchor.discovery_score - anchor.member_count FROM mv_community_search_counts anchor
            JOIN communities c ON c.id = anchor.community_id
            WHERE anchor.community_id = ${cursorId} AND c.deleted_at IS NULL`.append(visibility)
            .append(sql`), 0), ${cursorId})
    ORDER BY counts.discovery_score DESC, counts.community_id DESC
    LIMIT ${limit + 1}`)
        : sql`
    ORDER BY counts.discovery_score DESC, counts.community_id DESC
    LIMIT ${limit + 1}`
    case 'virtual_subscriptions':
      return virtualSubscriptionTail(cursorScore, cursorId, limit, listedVirtual)
    case 'trending':
      return cursorScore !== undefined && cursorId !== undefined
        ? sql` AND trending.id <> ${cursorId}
          AND (trending.rank_score, trending.id) < (${cursorScore} + COALESCE((
            SELECT anchor.rank_score - anchor.trending_score FROM mv_trending_communities anchor
            JOIN communities c ON c.id = anchor.id
            WHERE anchor.id = ${cursorId} AND c.deleted_at IS NULL`.append(visibility)
            .append(sql`), 0), ${cursorId})
    ORDER BY trending.rank_score DESC, trending.id DESC
    LIMIT ${limit + 1}`)
        : sql`
    ORDER BY trending.rank_score DESC, trending.id DESC
    LIMIT ${limit + 1}`
    default:
      return assertNever(sort, 'Unknown community sort')
  }
}

function virtualSubscriptionTail(
  cursorScore: number | undefined,
  cursorId: string | undefined,
  limit: number,
  listedVirtual: boolean,
): SQLStatement {
  const keyset =
    cursorScore !== undefined && cursorId !== undefined
      ? sql` AND (counts.virtual_subscription_count, counts.community_id) < (${cursorScore}, ${cursorId})`
      : sql``
  return listedVirtual
    ? keyset.append(
        sql` ORDER BY counts.virtual_subscription_count DESC, counts.community_id DESC LIMIT search_input.page_limit`,
      )
    : keyset.append(
        sql` ORDER BY counts.virtual_subscription_count DESC, counts.community_id DESC LIMIT ${limit + 1}`,
      )
}

/** Final ORDER BY over the selected candidate page. */
export function communitySelectedSortOrder(sort: CommunitySortMode): SQLStatement {
  switch (sort) {
    case 'name':
      return sql` ORDER BY selected.name ASC, selected.id ASC`
    case 'members':
      return sql` ORDER BY selected.member_count DESC, selected.id DESC`
    case 'discovery':
      return sql` ORDER BY selected.discovery_score DESC, selected.id DESC`
    case 'virtual_subscriptions':
      return sql` ORDER BY selected.virtual_subscription_count DESC, selected.id DESC`
    case 'trending':
      return sql` ORDER BY selected.rank_score DESC, selected.id DESC`
    default:
      return assertNever(sort, 'Unknown community sort')
  }
}
