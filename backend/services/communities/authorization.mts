import type { PrivateUser } from '@services/users/types'
import { isAdminUser, isModerationStaff } from '@services/users'
import { createCodedError } from '@vouchington/sentry'
import { IDENTITY_REQUIRED } from '@modules/on-error/error-codes'
import { getActiveCommunityBan } from './bans/get.mts'
import { getPendingApplicationForUser } from './applications/pending.mts'
import type { Community, CommunityMember } from './types.mts'
import sql, { type SQLStatement } from 'sql-template-strings'

export function currentUserCanUpdateCommunity(
  currentUser: PrivateUser | null,
  _community: Community,
  membership?: CommunityMember | null,
): boolean {
  if (!currentUser) return false
  if (currentUser.roles.includes('administrator')) return true
  return membership?.role === 'owner'
}

export function currentUserCanDeleteCommunity(
  currentUser: PrivateUser | null,
  _community: Community,
  membership?: CommunityMember | null,
): boolean {
  if (!currentUser) return false
  if (currentUser.roles.includes('administrator')) return true
  return membership?.role === 'owner'
}

export function currentUserCanModerateCommunity(
  currentUser: PrivateUser | null,
  _community: Community,
  membership?: CommunityMember | null,
): boolean {
  if (!currentUser) return false
  if (currentUser.roles.includes('administrator')) return true
  return membership?.role === 'owner' || membership?.role === 'moderator'
}

/** Site moderation staff can moderate publications, but not other community settings. */
export function currentUserCanModerateCommunityPublication(
  currentUser: PrivateUser | null,
  community: Community,
  membership?: CommunityMember | null,
): boolean {
  return (
    isModerationStaff(currentUser) ||
    currentUserCanModerateCommunity(currentUser, community, membership)
  )
}

export function currentUserCanPostInCommunity(
  currentUser: PrivateUser | null,
  _community: Community,
  membership?: CommunityMember | null,
): boolean {
  if (!currentUser) return false
  if (currentUser.roles.includes('administrator')) return true
  return !!membership && !membership.removed_at
}

export function assertCanCreateCommunity(currentUser: PrivateUser): void {
  if (currentUser.roles.includes('administrator')) return
  if (!currentUser.username) {
    throw createCodedError(403, 'A username is required to create a community', IDENTITY_REQUIRED)
  }
}

export function currentUserCanManageCommunityList(
  currentUser: PrivateUser | null,
  _community: Community,
  membership?: CommunityMember | null,
): boolean {
  if (!currentUser) return false
  if (currentUser.roles.includes('administrator')) return true
  return membership?.role === 'owner' || membership?.role === 'moderator'
}

export function currentUserCanManageCommunityBans(
  currentUser: PrivateUser | null,
  _community: Community,
  membership?: CommunityMember | null,
): boolean {
  if (!currentUser) return false
  if (currentUser.roles.includes('administrator')) return true
  return membership?.role === 'owner' || membership?.role === 'moderator'
}

export function currentUserCanViewCommunity(
  currentUser: PrivateUser | null,
  community: Community,
  membership: CommunityMember | null | undefined,
  hasActiveBan: boolean,
): boolean {
  if (community.visibility === 'public') return true
  if (!currentUser) return false
  if (currentUser.roles.includes('administrator')) return true
  // Private access ends as soon as the ban commits, even before membership cleanup runs.
  return !hasActiveBan && !!membership && !membership.removed_at
}

/** The calling query aliases communities as c. With a membership candidate set, no second probe is needed. */
export function communityViewerVisibilitySql(
  viewer: PrivateUser | null | undefined,
  membershipKnown = false,
): SQLStatement {
  if (isAdminUser(viewer ?? null)) return sql`TRUE`
  if (!viewer) return sql`c.visibility = 'public'`

  const checkMembership = membershipKnown
    ? sql``
    : sql`EXISTS (
        SELECT 1 FROM community_members cm
        WHERE cm.community_id = c.id AND cm.user_id = ${viewer.id} AND cm.removed_at IS NULL
      ) AND `
  return sql`(c.visibility = 'public' OR (`
    .append(checkMembership)
    .append(noActiveCommunityViewerBanSql(viewer.id))
    .append(sql`))`)
}

export function noActiveCommunityViewerBanSql(viewerId: string): SQLStatement {
  // A scalar probe with the active-expiry index order keeps generic plans from
  // choosing a per-community history scan when ban rows are skewed toward one user.
  return sql`(SELECT TRUE FROM community_bans ban
    WHERE ban.community_id = c.id AND ban.user_id = ${viewerId}
      AND ban.lifted_at IS NULL
      AND COALESCE(ban.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
    ORDER BY COALESCE(ban.expires_at, 'infinity'::timestamptz), ban.id
    LIMIT 1) IS NOT TRUE`
}

/** Questions also serve prospective applicants accepted by createApplication. */
export async function currentUserCanViewCommunityApplicationQuestions(
  currentUser: PrivateUser | null,
  community: Community,
  membership?: CommunityMember | null,
): Promise<boolean> {
  if (community.visibility === 'public' || currentUser?.roles.includes('administrator')) return true
  if (!currentUser || community.visibility !== 'private') return false
  const [ban, pending] = await Promise.all([
    getActiveCommunityBan(community.id, currentUser.id, { readOnly: false }),
    getPendingApplicationForUser(community.id, currentUser.id),
  ])
  // Pending applicants can already view the detail page, including after eligibility changes.
  if (pending) return true
  return (
    !ban &&
    (currentUserCanViewCommunity(currentUser, community, membership, false) ||
      (!community.archived_at && !membership))
  )
}
