import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { getPrivateUserByAny } from '@services/users/get'
import { assertNotSuspended, withAuthenticatedRoles } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import { lockCommunityWithViewer } from '../load-with-viewer.mts'
import { currentUserCanModerateCommunity } from '../authorization.mts'

/** Serialize active restriction-set changes with delegated community contribution decisions. */
export async function lockCommunityRestrictionWrites(
  query: TransactionQuery,
  communityId: string,
  currentUser: PrivateUser,
): Promise<{ archived_at: Date | null }> {
  const actorId = currentUser.id
  await query(sql`/* lockCommunityRestrictionWrites.membership */
    SELECT id FROM community_members
    WHERE community_id = ${communityId} AND user_id = ${actorId} AND removed_at IS NULL
  `)
  const actor = await getPrivateUserByAny(actorId, { query })
  assert(actor, 401, 'User not found')
  assertNotSuspended(actor)
  const loaded = await lockCommunityWithViewer(query, communityId, actorId)
  assert(loaded, 404, 'Community not found')
  const { community, membership } = loaded
  // The re-read catches a role removed meanwhile; it cannot add one the session does not carry.
  const authorized = withAuthenticatedRoles(actor, currentUser)
  assert(currentUserCanModerateCommunity(authorized, community, membership), 403, 'Forbidden')
  return { archived_at: community.archived_at }
}
