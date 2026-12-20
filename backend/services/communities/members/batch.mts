import { read } from '@data-stores/psql'
import type { QueryExecutor, QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import type { CommunityMember } from '../types.mts'

export async function getCommunityMemberBatch(
  userId: string,
  communityIds: string[],
  options?: QueryOptions,
): Promise<Record<string, CommunityMember>> {
  if (communityIds.length === 0) return {}
  const execute = (query: QueryExecutor) =>
    query<CommunityMember>(
      sql`/* getCommunityMemberBatch */
    SELECT id, community_id, user_id, role,
      should_suppress_community_digests_while_on_vacation, approved_by_id,
      created_at, updated_at, removed_at, removed_by_id,
      suspected_ban_evader_at, suspected_ban_evader_source_user_id,
      suspected_ban_evader_score, suspected_ban_evader_dismissed_at,
      suspected_ban_evader_dismissed_by_id
    FROM community_members
    WHERE user_id = ${userId}
      AND community_id = ANY(${communityIds}::uuid[])
      AND removed_at IS NULL
    `,
    )
  const { rows } = await execute(options?.query ?? read)
  return Object.fromEntries(rows.map((r: CommunityMember) => [r.community_id, r]))
}

const memberColumns = sql`
  member.id, member.community_id, member.user_id, member.role,
  member.should_suppress_community_digests_while_on_vacation, member.approved_by_id,
  member.created_at, member.updated_at, member.removed_at, member.removed_by_id,
  member.suspected_ban_evader_at, member.suspected_ban_evader_source_user_id,
  member.suspected_ban_evader_score, member.suspected_ban_evader_dismissed_at,
  member.suspected_ban_evader_dismissed_by_id
`

/** Actor and target membership in one community, after the caller holds their user locks. */
export async function getActiveCommunityMembersForUsers(
  communityId: string,
  userIds: string[],
  options?: QueryOptions,
): Promise<Map<string, CommunityMember>> {
  if (userIds.length === 0) return new Map()
  const statement = sql`/* getActiveCommunityMembersForUsers */
    SELECT `
  statement.append(memberColumns)
  statement.append(sql`
    FROM community_members member
    WHERE member.community_id = ${communityId}
      AND member.user_id = ANY(${userIds}::uuid[])
      AND member.removed_at IS NULL
  `)
  const execute = (query: QueryExecutor) => query<CommunityMember>(statement)
  const { rows } = await execute(options?.query ?? read)
  return new Map(rows.map(row => [row.user_id, row]))
}

export async function getActiveCommunityMembersById(
  membershipIds: string[],
  options: QueryOptions,
): Promise<Map<string, CommunityMember>> {
  const statement = sql`/* getActiveCommunityMembersById */ SELECT `
  statement.append(memberColumns)
  statement.append(sql`
    FROM community_members member
    WHERE member.id = ANY(${membershipIds}::uuid[]) AND member.removed_at IS NULL
  `)
  const { rows } = await read<CommunityMember>(statement, options)
  return new Map(rows.map(row => [row.user_id, row]))
}
