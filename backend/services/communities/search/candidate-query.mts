import sql, { type SQLStatement } from 'sql-template-strings'
import type { CommunitySortMode } from '../search-types.mts'
import { startTrendingCommunityCandidates } from './trending-candidates.mts'
import { appendCommunityTextProbe } from './text-filter.mts'
import type { CommunitySearchCursor } from './cursor.mts'

type RankColumn = 'member_count' | 'virtual_subscription_count'

const COUNT_COLUMNS =
  'list_item_count, member_count, virtual_subscription_count, proxy_follow_count, proxy_mute_count'
const CANDIDATE_COLUMNS = `id, name, ${COUNT_COLUMNS}`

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
    query.append(
      sort === 'name'
        ? sql`candidate_communities AS MATERIALIZED (SELECT c.id, c.name`
        : sql`ranked_communities AS MATERIALIZED (SELECT c.id, c.name`,
    )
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

export function appendZeroRankCommunityCandidates(
  query: SQLStatement,
  input: {
    rankColumn: RankColumn
    eligibility: SQLStatement
    limit: number
    cursor: CommunitySearchCursor
    search?: string
    memberUserId?: string
  },
): void {
  const { rankColumn, eligibility, limit, cursor, search, memberUserId } = input
  query.append(sql`
    ), zero_rank_communities AS MATERIALIZED (
      SELECT c.id, c.name,
        COALESCE(counts.list_item_count, 0) AS list_item_count,
        COALESCE(counts.member_count, 0) AS member_count,
        COALESCE(counts.virtual_subscription_count, 0) AS virtual_subscription_count,
        COALESCE(counts.proxy_follow_count, 0) AS proxy_follow_count,
        COALESCE(counts.proxy_mute_count, 0) AS proxy_mute_count
      FROM communities c`)
  if (memberUserId) query.append(sql` JOIN member_matches member_match ON member_match.id = c.id`)
  if (search) appendCommunityTextProbe(query, search)
  query.append(sql`
      LEFT JOIN LATERAL (SELECT `)
  query.append(COUNT_COLUMNS)
  query.append(sql`
        FROM mv_community_search_counts
        WHERE community_id = c.id LIMIT 1
      ) counts ON TRUE
      WHERE c.deleted_at IS NULL`)
  query.append(` AND COALESCE(counts.${rankColumn}, 0) = 0`).append(eligibility)
  if (cursor.cursorScore === 0 && cursor.cursorId !== undefined)
    query.append(sql` AND c.id < ${cursor.cursorId}`)
  if (cursor.cursorScore !== undefined && cursor.cursorScore < 0) query.append(sql` AND FALSE`)
  // A full ranked page leaves zero work for the live zero-score branch.
  query.append(sql`
      ORDER BY c.id DESC
      LIMIT GREATEST(${limit + 1} - (SELECT count(*) FROM ranked_communities), 0)
    ), candidate_communities AS (`)
  query.append(` SELECT ${CANDIDATE_COLUMNS} FROM ranked_communities
      UNION ALL
      SELECT ${CANDIDATE_COLUMNS} FROM zero_rank_communities`)
}
