import sql, { type SQLStatement } from 'sql-template-strings'
import type { CommunitySortMode } from '../search-types.mts'
import { startTrendingCommunityCandidates } from './trending-candidates.mts'
import { appendCommunityTextProbe } from './text-filter.mts'

export function startCommunityCandidates(
  sort: CommunitySortMode,
  hasListItems: boolean,
  limit: number,
  search?: string,
  memberUserId?: string,
): SQLStatement {
  if (sort === 'trending') return startTrendingCommunityCandidates(search, memberUserId)
  const listedVirtual = hasListItems && sort === 'virtual_subscriptions'
  // Viewer memberships stay a plain set. Text stays a correlated probe on the ordered walk
  // so a common term stops at the page in both plan-cache modes.
  const textFromMembers = Boolean(search) && Boolean(memberUserId) && !listedVirtual
  const textFromCounts = Boolean(search) && !memberUserId && sort !== 'name' && !listedVirtual
  const query = sql`/* searchCommunities */ WITH `
  if (memberUserId)
    query.append(sql`member_matches AS (
      SELECT community_id AS id FROM community_members
      WHERE user_id = ${memberUserId} AND removed_at IS NULL
    ), `)
  if (listedVirtual) {
    query.append(sql`search_input AS MATERIALIZED (SELECT ${limit + 1}::int AS page_limit),
      candidate_communities AS MATERIALIZED (
        SELECT picked.* FROM search_input CROSS JOIN LATERAL (
          SELECT c.id, c.name`)
  } else {
    query.append(sql`candidate_communities AS MATERIALIZED (SELECT c.id, c.name`)
  }
  query.append(sql`, counts.list_item_count, counts.member_count, counts.virtual_subscription_count,
    counts.proxy_follow_count, counts.proxy_mute_count`)
  appendCandidateFrom(query, { listedVirtual, textFromMembers, textFromCounts, search })
  if (memberUserId && !textFromMembers)
    query.append(sql` JOIN member_matches member_match ON member_match.id = c.id`)
  if (sort === 'name')
    query.append(sql` LEFT JOIN mv_community_search_counts counts ON counts.community_id = c.id`)
  else if (!listedVirtual && !textFromCounts)
    query.append(sql` JOIN mv_community_search_counts counts ON counts.community_id = c.id`)
  query.append(sql` WHERE c.deleted_at IS NULL`)
  return query
}

function appendCandidateFrom(
  query: SQLStatement,
  options: {
    listedVirtual: boolean
    textFromMembers: boolean
    textFromCounts: boolean
    search?: string
  },
): void {
  const { listedVirtual, textFromMembers, textFromCounts, search } = options
  if (listedVirtual && !search) {
    query.append(sql` FROM mv_community_search_counts counts
      JOIN LATERAL (SELECT * FROM communities c WHERE c.id = counts.community_id) c ON TRUE`)
    return
  }
  if (textFromMembers) {
    query.append(sql` FROM member_matches member_match
      JOIN communities c ON c.id = member_match.id`)
  } else if (listedVirtual || textFromCounts) {
    query.append(sql` FROM mv_community_search_counts counts
      JOIN communities c ON c.id = counts.community_id`)
  } else {
    query.append(sql` FROM communities c`)
  }
  if (search) appendCommunityTextProbe(query, search)
}
