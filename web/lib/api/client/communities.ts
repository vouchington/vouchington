'use client'
import { clientApi } from './instance'
import type { CreateCommunityInput, UpdateCommunityInput } from './community-inputs'
import { searchMyCommunities } from './community-search'
import type {
  Community,
  CommunityResponseBody,
  CommunityInvite,
  CreatedCommunityInvite,
  CommunityMemberRole,
  CommunityPinnedPostsResponseBody,
  CommunityPostTypeSettingsResponseBody,
} from '@/types/api-responses'
import type { CommunityApplicationResponseBody } from '@/types/api-responses/community-applications'
export {
  banMember,
  liftBan,
  liftAllBans,
  fetchCommunityBan,
  fetchCommunityBans,
} from './community-bans'
export { fetchCommunities, searchMyCommunities } from './community-search'
export { archiveCommunity, unarchiveCommunity } from './community-archive'

export function createCommunity(input: CreateCommunityInput): Promise<CommunityResponseBody> {
  return clientApi.post<CommunityResponseBody>('/api/v1/communities', input)
}
export function updateCommunity(
  idOrSlug: string,
  input: UpdateCommunityInput,
): Promise<CommunityResponseBody> {
  return clientApi.patch<CommunityResponseBody>(`/api/v1/communities/${idOrSlug}`, input)
}
export function updateCommunityPostTypeSettings(
  idOrSlug: string,
  input: { should_allow_review_posts?: boolean; should_allow_experience_posts?: boolean },
): Promise<CommunityPostTypeSettingsResponseBody> {
  return clientApi.patch<CommunityPostTypeSettingsResponseBody>(
    `/api/v1/communities/${idOrSlug}/post-type-settings`,
    input,
  )
}
export function joinCommunity(idOrSlug: string): Promise<void> {
  return clientApi.post(`/api/v1/communities/${idOrSlug}/members`)
}
export function leaveCommunity(idOrSlug: string): Promise<void> {
  return clientApi.delete(`/api/v1/communities/${idOrSlug}/members`)
}
export function updateMemberRole(
  idOrSlug: string,
  userId: string,
  role: CommunityMemberRole,
): Promise<void> {
  return clientApi.patch(`/api/v1/communities/${idOrSlug}/members/${userId}`, { role })
}
export function removeMember(idOrSlug: string, userId: string): Promise<void> {
  return clientApi.delete(`/api/v1/communities/${idOrSlug}/members/${userId}`)
}
export function applyToCommunity(
  slug: string,
  communityId: string,
  answers: Record<string, unknown>,
  message?: string,
): Promise<void> {
  return clientApi.post(`/api/v1/communities/${slug}/applications`, {
    community_id: communityId,
    answers,
    ...(message ? { message } : {}),
  })
}
export function getCommunityApplication(
  idOrSlug: string,
  applicationId: string,
): Promise<CommunityApplicationResponseBody> {
  return clientApi.get<CommunityApplicationResponseBody>(
    `/api/v1/communities/${idOrSlug}/applications/${applicationId}`,
  )
}
export function approveApplication(idOrSlug: string, applicationId: string): Promise<void> {
  return clientApi.patch(`/api/v1/communities/${idOrSlug}/applications/${applicationId}`, {
    status: 'approved',
  })
}
export function rejectApplication(
  idOrSlug: string,
  applicationId: string,
  rejectionReason: string,
): Promise<void> {
  return clientApi.patch(`/api/v1/communities/${idOrSlug}/applications/${applicationId}`, {
    status: 'rejected',
    reason: rejectionReason,
  })
}

// The approval names the version the moderator saw, and fails with 409 once the post has changed.
export function approvePost(
  idOrSlug: string,
  postId: string,
  reviewVersion: string | undefined,
  reasonCode?: string,
): Promise<void> {
  return clientApi.patch(`/api/v1/communities/${idOrSlug}/posts/${postId}`, {
    status: 'approved',
    review_version: reviewVersion,
    ...(reasonCode ? { reason_code: reasonCode } : {}),
  })
}

// Platform staff decisions need a stable reason code. Community moderators send none when they
// approve or reject; unpublishing always sends one.
export const STAFF_APPROVED_REASON_CODE = 'staff_approved'
export const STAFF_PRIVATE_NOTE_MAX_LENGTH = 4000
// The server reads a moderator's text as `reason`, which the author sees, and a staff member's as
// `private_note`, which the author does not. It ignores `reason` from staff.
export function rejectPost(
  idOrSlug: string,
  postId: string,
  { isStaff, text }: { isStaff: boolean; text: string },
): Promise<void> {
  const privateNote = text.trim()
  return clientApi.patch(`/api/v1/communities/${idOrSlug}/posts/${postId}`, {
    status: 'rejected',
    ...(isStaff
      ? { reason_code: 'staff_rejected', ...(privateNote ? { private_note: privateNote } : {}) }
      : { reason: text }),
  })
}
export function unpublishCommunityPost(idOrSlug: string, postId: string): Promise<void> {
  return clientApi.patch(`/api/v1/communities/${idOrSlug}/posts/${postId}`, {
    status: 'unpublished',
    reason_code: 'staff_unpublished',
  })
}

export function sendInvite(
  idOrSlug: string,
  input: { email?: string; username?: string },
): Promise<{ community_invite: CreatedCommunityInvite }> {
  return clientApi.post<{ community_invite: CreatedCommunityInvite }>(
    `/api/v1/communities/${idOrSlug}/invites`,
    input,
  )
}

export function revokeInvite(idOrSlug: string, inviteId: string): Promise<void> {
  return clientApi.delete(`/api/v1/communities/${idOrSlug}/invites/${inviteId}`)
}

export function redeemInviteCode(code: string): Promise<{ community_invite: CommunityInvite }> {
  return clientApi.post<{ community_invite: CommunityInvite }>(
    '/api/v1/communities/invite-redemptions',
    { code },
  )
}

export function transferOwnership(idOrSlug: string, userId: string): Promise<void> {
  return clientApi.post(`/api/v1/communities/${idOrSlug}/ownership-transfers`, { user_id: userId })
}

const MY_COMMUNITIES_PAGE_LIMIT = 100
type MyCommunitiesListener = (communities: Community[]) => void

export async function loadMyCommunities(
  after?: string,
  available: Community[] = [],
  onAvailableCommunities?: MyCommunitiesListener,
): Promise<Community[]> {
  const response = await searchMyCommunities(MY_COMMUNITIES_PAGE_LIMIT, after)
  const page = response.results.flatMap(result => {
    const community = response.communities[result.id]
    return community && !community.archived_at ? [community] : []
  })
  const communities = available.concat(page)
  if (page.length > 0) onAvailableCommunities?.([...communities])
  const nextAfter = response.page_info.has_next_page
    ? (response.page_info.end_cursor ?? undefined)
    : undefined
  return nextAfter ? loadMyCommunities(nextAfter, communities, onAvailableCommunities) : communities
}

export function fetchCommunityPinnedPosts(
  idOrSlug: string,
): Promise<CommunityPinnedPostsResponseBody> {
  return clientApi.get<CommunityPinnedPostsResponseBody>(
    `/api/v1/communities/${idOrSlug}/pinned-posts`,
  )
}

export function setCommunityPinnedPosts(
  idOrSlug: string,
  postIds: string[],
): Promise<CommunityPinnedPostsResponseBody> {
  return clientApi.put<CommunityPinnedPostsResponseBody>(
    `/api/v1/communities/${idOrSlug}/pinned-posts`,
    { post_ids: postIds },
  )
}

export { addCommunityListItemByType, removeCommunityListItem } from './community-list-items'
