import type { PrivateUser } from '@services/users/types'
import type { QueryOptions } from '@data-stores/psql/types'
import type { CommunityWithOwner } from '@services/communities/get'
import { currentUserCanViewCommunity } from '@services/communities/authorization'
import { getCommunityMemberBatch } from '@services/communities/members/batch'
import { getCommunityIdsWithActiveBan } from '@services/communities/bans/get'

/**
 * Filters a batch of communities to those the current viewer is allowed to see.
 * Private communities require active membership and no active ban for ordinary viewers.
 */
export async function filterViewableCommunities(
  currentUser: PrivateUser | null,
  communities: CommunityWithOwner[],
  options?: QueryOptions,
): Promise<CommunityWithOwner[]> {
  if (communities.length === 0) return []
  if (!currentUser) return communities.filter(c => c.visibility === 'public')
  if (currentUser.roles.includes('administrator')) return communities

  const privateCommunityIds: string[] = []
  for (const c of communities) {
    if (c.visibility !== 'public') privateCommunityIds.push(c.id)
  }

  if (privateCommunityIds.length === 0) return communities
  const memberships = await getCommunityMemberBatch(currentUser.id, privateCommunityIds, options)
  const bannedCommunityIds = await getCommunityIdsWithActiveBan(
    currentUser.id,
    privateCommunityIds,
    options,
  )

  return communities.filter(c =>
    currentUserCanViewCommunity(currentUser, c, memberships[c.id], bannedCommunityIds.has(c.id)),
  )
}
