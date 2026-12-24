import type { PrivateUser } from '@services/users/types'
import type { Community, CommunityMember } from '@services/communities/types'
import { currentUserCanModerateCommunity } from '@services/communities/authorization'
import { isAdminUser } from '@services/users/authorization'

export type CommunityAiAgentEntitlement = {
  allowed: boolean
  /** Clients show a sentence for it in the language of the member. */
  reason: 'administrators_only' | 'moderators_only' | null
}

export function currentUserCanManageCommunityAiAgents(
  currentUser: PrivateUser | null,
  community: Community,
  membership: CommunityMember | null | undefined,
): boolean {
  if (!currentUser) return false
  return currentUserCanModerateCommunity(currentUser, community, membership)
}

export function getCommunityAiAgentEntitlement(
  currentUser: PrivateUser,
  community: Community,
  membership: CommunityMember | null | undefined,
  isBaseline = false,
): CommunityAiAgentEntitlement {
  if (isBaseline && !isAdminUser(currentUser)) {
    return { allowed: false, reason: 'administrators_only' }
  }

  if (!currentUserCanManageCommunityAiAgents(currentUser, community, membership)) {
    return { allowed: false, reason: 'moderators_only' }
  }

  return { allowed: true, reason: null }
}
