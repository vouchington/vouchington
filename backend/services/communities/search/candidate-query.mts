import sql, { type SQLStatement } from 'sql-template-strings'
import type { CommunitySortMode } from '../search-types.mts'
import { startTrendingCommunityCandidates } from './trending-candidates.mts'
import { appendCommunityTextProbe } from './text-filter.mts'
import type { CommunitySearchCursor } from './cursor.mts'

type RankColumn = 'member_count' | 'discovery_score' | 'virtual_subscription_count'

// How far below the newest snapshot ID a new community's ID can be. IDs are made before the row
// commits, on servers whose clocks differ, so this covers save time plus clock difference.
const SNAPSHOT_ID_OVERLAP_SECONDS = 60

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
  const query = sql` WITH `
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
        : sql`candidate_communities AS MATERIALIZED ((SELECT c.id, c.name`,
    )
  }
  query.append(sql`, counts.list_item_count, counts.member_count, counts.discovery_score, counts.virtual_subscription_count,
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

export function appendNewCommunityCandidates(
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
    ) UNION ALL (
      SELECT c.id, c.name, 0 AS list_item_count, 0 AS member_count, 0 AS discovery_score,
        0 AS virtual_subscription_count, 0 AS proxy_follow_count, 0 AS proxy_mute_count
      FROM communities c`)
  if (memberUserId) query.append(sql` JOIN member_matches member_match ON member_match.id = c.id`)
  if (search) appendCommunityTextProbe(query, search)
  query.append(sql`
      WHERE c.deleted_at IS NULL`)
  // Snapshot rows with zero counts are already ranked. Ids are not saved in id order, so seek
  // from just below the newest snapshot ID and skip the rows the snapshot already holds. The
  // skip is a scalar probe: NOT EXISTS plans as a join that reads the whole snapshot.
  query
    .append(sql`
      AND c.id > COALESCE((
        SELECT fn_min_uuidv7(
          uuid_extract_timestamp(community_id) - make_interval(secs => ${SNAPSHOT_ID_OVERLAP_SECONDS})
        )
        FROM mv_community_search_counts ORDER BY community_id DESC LIMIT 1
      ), '00000000-0000-0000-0000-000000000000'::uuid)
      AND (
        SELECT true FROM mv_community_search_counts snapshot
        WHERE snapshot.community_id = c.id LIMIT 1
      ) IS NOT TRUE`)
    .append(eligibility)
  if (cursor.cursorScore === 0 && cursor.cursorId !== undefined)
    query.append(sql` AND c.id < ${cursor.cursorId}`)
  if (cursor.cursorScore !== undefined && cursor.cursorScore < 0) query.append(sql` AND FALSE`)
  query.append(sql`
      ORDER BY c.id DESC LIMIT ${limit + 1}
    )`)
  query.append(` ORDER BY ${rankColumn} DESC, id DESC`)
  query.append(sql` LIMIT ${limit + 1}`)
}
