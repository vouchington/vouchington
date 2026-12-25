import { getTopicByAnyCachedBatch, getUserPublicByAnyCachedBatch } from '@services/entity-fetch'
import { getCommunityMember } from '@services/communities/members/get'
import {
  getAuthorCommunityReviewState,
  getCommunityRejectionReason,
  getModeratorCommunityReviewState,
  isOwnReviewablePost,
} from '@services/communities/publications/author-review-state'
import { getCommunityPostReview } from '@services/communities/publications/get'
import type { CommunityMemberRole } from '@services/communities/types'
import {
  currentUserCanDeletePost,
  currentUserCanLockPost,
  currentUserCanUnpublishFromCommunity,
  isPostContentEditable,
  type Post,
} from '@services/posts'
import { isModerationStaff } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import renderMarkdown from '@services/markdown'
import type { getAdminUserIdsFromPosts } from '@services/markdown/admin-users'

export async function getPostDetailPermissions(
  currentUser: PrivateUser | null,
  post: Post,
  communityMemberRole: CommunityMemberRole | null,
  canUpdatePost: boolean,
  { review, state }: PostDetailCommunityReview,
) {
  const fields: Record<string, boolean> = {}
  const isReadOnlyReview = state === 'community_removed' || state === 'community_rejected'
  if (currentUser && canUpdatePost && !isReadOnlyReview) {
    fields.can_edit_content = isPostContentEditable(currentUser, post, Date.now())
  }
  if (!isReadOnlyReview && currentUserCanDeletePost(currentUser, post, { communityMemberRole })) {
    fields.can_delete = true
  }
  if (currentUserCanUnpublishFromCommunity(currentUser, post, { communityMemberRole })) {
    if (review?.approved_at && !review.rejected_at && !review.unpublished_at) {
      fields.can_unpublish_from_community = true
    }
  }
  // Until a community publishes a post, the lock routes admit only site moderation staff to it.
  const lockRouteAdmits = !state || isModerationStaff(currentUser)
  if (lockRouteAdmits && currentUserCanLockPost(currentUser, post, { communityMemberRole }))
    fields.can_lock = true
  return fields
}

type PostDetailCommunityReview = {
  review: Awaited<ReturnType<typeof getCommunityPostReview>> | null
  state: ReturnType<typeof getAuthorCommunityReviewState>
  rejectionReason: string | null
}

/** The one read of the post's review row, shared by the state notice, rejection reason, and permissions. */
export async function getPostDetailCommunityReview(
  currentUser: PrivateUser | null,
  post: Post,
  membership: ReturnType<typeof getPostDetailCommunityMember>,
): Promise<PostDetailCommunityReview> {
  const none: PostDetailCommunityReview = { review: null, state: null, rejectionReason: null }
  if (!currentUser || !post.community_id) return none
  const own = isOwnReviewablePost(currentUser, post)
  const isStaff = isModerationStaff(currentUser)
  const communityMemberRole = own ? null : ((await membership)?.role ?? null)
  const isCommunityMod =
    !own && currentUserCanUnpublishFromCommunity(currentUser, post, { communityMemberRole })
  if (!own && !isStaff && !isCommunityMod) return none
  const review = await getCommunityPostReview(post.community_id, post.id)
  const state = own
    ? getAuthorCommunityReviewState(currentUser, post, review)
    : getModeratorCommunityReviewState(currentUser, post, review, communityMemberRole)
  const canReadReason =
    post.clearance_status !== 'rejected' &&
    (state === 'community_rejected' ||
      state === 'community_removed' ||
      (isStaff && post.created_by_id !== currentUser.id))
  const rejectionReason = canReadReason ? getCommunityRejectionReason(review) : null
  return { review, state, rejectionReason }
}

export async function getPostDetailCommunityMember(currentUser: PrivateUser | null, post: Post) {
  if (!currentUser || !post.community_id) return null
  return getCommunityMember(post.community_id, currentUser.id)
}

export async function getPostExperienceReferralTopics(post: Post) {
  if (post.post_type !== 'experience') return []
  const ids = (post.structured_data as { topic_ids?: string[] } | null)?.topic_ids
  if (!ids?.length) return []
  const topics = await getTopicByAnyCachedBatch(ids)
  return topics.flatMap(topic => {
    if (!topic || (topic.topic_type !== 'referral_program' && !topic.referral_program_id)) return []
    return [
      {
        id: topic.id,
        slug: topic.slug,
        topic_type: topic.topic_type,
        referral_program_id: topic.referral_program_id,
        referral_program_slug: topic.referral_program_slug,
      },
    ]
  })
}

/**
 * The author, whose bio the aside renders, and a recommendation's reviewer, in one cached batch.
 * Every profile write evicts the shared public user entry both come from.
 */
export async function getPostDetailUsers(post: Post, authorId: string | null) {
  const reviewerId = post.topic_recommendation?.reviewed_by_id
  const ids = [...new Set([authorId, reviewerId].filter((id): id is string => Boolean(id)))]
  const found = ids.length ? await getUserPublicByAnyCachedBatch(ids) : []
  const byId = new Map(found.flatMap(user => (user ? [[user.id, user] as const] : [])))
  const reviewer = reviewerId ? byId.get(reviewerId) : undefined
  return {
    author: (authorId && byId.get(authorId)) || null,
    reviewers: reviewer ? { [reviewer.id]: reviewer } : undefined,
  }
}

export async function renderPostAuthorBio(
  authorId: string | null,
  authorBio: Promise<Awaited<ReturnType<typeof getPostDetailUsers>>['author']>,
  adminIds: ReturnType<typeof getAdminUserIdsFromPosts>,
) {
  const [bio, admins] = await Promise.all([authorBio, adminIds])
  if (!bio?.markdown) return ''
  const isAuthorAdmin = authorId ? admins.has(authorId) : false
  return renderMarkdown(bio.markdown, {
    allowHtml: isAuthorAdmin,
    nofollowLinks: !isAuthorAdmin,
    proxyImages: true,
  })
}
