import { read } from '@data-stores/psql'
import type { QueryExecutor, QueryOptions } from '@data-stores/psql/types'
import { COMMUNITY_MEMBER_COLUMNS } from '@services/entity-cache/community-member-columns'
import sql from 'sql-template-strings'
import type { CommunityMember } from '../types.mts'

export async function getCommunityMemberBatch(
  userId: string,
  communityIds: string[],
  options?: QueryOptions,
): Promise<Record<string, CommunityMember>> {
  if (communityIds.length === 0) return {}
  const statement = sql`/* getCommunityMemberBatch */
    SELECT `
  statement.append(COMMUNITY_MEMBER_COLUMNS)
  statement.append(sql`
    FROM community_members
    WHERE user_id = ${userId}
      AND community_id = ANY(${communityIds}::uuid[])
      AND removed_at IS NULL
    `)
  const execute = (query: QueryExecutor) => query<CommunityMember>(statement)
  const { rows } = await execute(options?.query ?? read)
  return Object.fromEntries(rows.map((r: CommunityMember) => [r.community_id, r]))
}

/** The given users' active memberships in one community, keyed by user id. Takes no lock. */
export async function getActiveCommunityMembersForUsers(
  communityId: string,
  userIds: string[],
  options?: QueryOptions,
): Promise<Map<string, CommunityMember>> {
  if (userIds.length === 0) return new Map()
  const statement = sql`/* getActiveCommunityMembersForUsers */
    SELECT `
  statement.append(COMMUNITY_MEMBER_COLUMNS)
  statement.append(sql`
    FROM community_members
    WHERE community_id = ${communityId}
      AND user_id = ANY(${userIds}::uuid[])
      AND removed_at IS NULL
  `)
  const execute = (query: QueryExecutor) => query<CommunityMember>(statement)
  const { rows } = await execute(options?.query ?? read)
  return new Map(rows.map(row => [row.user_id, row]))
}
