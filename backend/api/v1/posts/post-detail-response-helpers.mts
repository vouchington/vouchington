import { getTopicByAnyCachedBatch, getUserPublicByAnyCachedBatch } from '@services/entity-fetch'
import { getCommunityMember } from '@services/communities/members/get'
import { getCommunityPostReview } from '@services/communities/publications/get'
import type { CommunityMemberRole } from '@services/communities/types'
import {
  currentUserCanDeletePost,
  currentUserCanLockPost,
  currentUserCanUnpublishFromCommunity,
  isPostContentEditable,
  type Post,
} from '@services/posts'
import type { PrivateUser } from '@services/users/types'

export async function getPostDetailPermissions(
  currentUser: PrivateUser | null,
  post: Post,
  communityMemberRole: CommunityMemberRole | null,
  canUpdatePost: boolean,
  { published }: { published: boolean },
) {
  const fields: Record<string, boolean> = {}
  if (currentUser && canUpdatePost) {
    fields.can_edit_content = isPostContentEditable(currentUser, post, Date.now())
  }
  if (currentUserCanDeletePost(currentUser, post, { communityMemberRole })) fields.can_delete = true
  if (currentUserCanUnpublishFromCommunity(currentUser, post, { communityMemberRole })) {
    const review = await getCommunityPostReview(post.community_id!, post.id)
    if (review?.approved_at && !review.rejected_at && !review.unpublished_at) {
      fields.can_unpublish_from_community = true
    }
  }
  // The lock routes do not admit an author to a post the community has not published.
  if (published && currentUserCanLockPost(currentUser, post, { communityMemberRole }))
    fields.can_lock = true
  return fields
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
