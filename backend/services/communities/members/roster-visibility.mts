import type { QueryOptions } from '@data-stores/psql/types'
import type { PrivateUser } from '@services/users/types'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { CommunityMember, CommunityMemberRosterVisibility } from '../types.mts'
import { appendUserMembershipPrivacyFilter } from './member-privacy-filter.mts'

export function appendMemberRosterVisibilityFilter(
  query: SQLStatement,
  roster: 'all' | 'moderators' | 'privacy',
  currentUser: PrivateUser | null,
) {
  switch (roster) {
    case 'all':
    case 'moderators':
      return
    case 'privacy':
      query.append(sql` AND (cm.role IN ('owner', 'moderator') OR `)
      appendUserMembershipPrivacyFilter(query, currentUser)
      query.append(sql`)`)
      return
    default: {
      const unexpected: never = roster
      throw new Error(`Unexpected member roster ${String(unexpected)}`)
    }
  }
}

export function memberRosterFilter(
  options:
    | (QueryOptions & {
        currentUser?: PrivateUser | null
        rosterVisibility?: CommunityMemberRosterVisibility
        viewerMembership?: CommunityMember | null
      })
    | undefined,
): 'all' | 'moderators' | 'privacy' {
  const currentUser = options?.currentUser ?? null
  const canModerateRoster =
    currentUser?.roles.includes('administrator') ||
    options?.viewerMembership?.role === 'owner' ||
    options?.viewerMembership?.role === 'moderator'
  if (canModerateRoster) return 'all'
  const regularMembersVisible = communityRosterAllowsRegularMembers(
    options?.rosterVisibility ?? 'public',
    currentUser,
    options?.viewerMembership,
  )
  return regularMembersVisible ? 'privacy' : 'moderators'
}

function communityRosterAllowsRegularMembers(
  rosterVisibility: CommunityMemberRosterVisibility,
  currentUser: PrivateUser | null,
  viewerMembership: CommunityMember | null | undefined,
): boolean {
  switch (rosterVisibility) {
    case 'public':
      return true
    case 'users':
      return !!currentUser
    case 'members':
      return !!viewerMembership && !viewerMembership.removed_at
    case 'moderators':
      return false
  }
}
