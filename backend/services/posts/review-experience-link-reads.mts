import { write } from '@data-stores/psql'
import type { CommunityReviewState } from '@services/communities/publications/author-review-state'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import { POST_CONTENT_LIMITS_MAX_VALUES } from '@services/post-content-limits'
import { isModerationStaff, type PrivateUser } from '@services/users'
import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import sql from 'sql-template-strings'
import { getExperienceSeriesPreviews } from './experience-series-read.mts'
import type { Post } from './types.mts'

const STORED_LINK_LIMIT = POST_CONTENT_LIMITS_MAX_VALUES.review_experience_links_max_items

type ReviewLinkPost = Pick<Post, 'id' | 'post_type' | 'clearance_status' | 'created_by_id'>

export function reviewExperienceSidecars(
  currentUser: PrivateUser | null,
  post: ReviewLinkPost,
  canUpdatePost: boolean,
  communityReviewState: CommunityReviewState | null,
) {
  const includeEditableLinks =
    post.post_type === 'review' && canUpdatePost && currentUser?.id === post.created_by_id
  const links = readReviewLinkedExperiences(currentUser, post, {
    includeEditableLinks,
    isReviewAccessSettled: communityReviewState === 'community_removed',
  })
  return {
    review_linked_experiences: links.then(result => result?.linkedExperiences),
    review_editable_linked_experiences: includeEditableLinks
      ? links.then(result => result?.editableExperiences)
      : undefined,
    review_other_anonymity_experiences: includeEditableLinks
      ? links.then(result => result?.otherAnonymityExperiences)
      : undefined,
    review_saved_experience_link_count: includeEditableLinks
      ? countSavedReviewExperienceLinks(post.id)
      : undefined,
  }
}

async function countSavedReviewExperienceLinks(reviewPostId: string): Promise<number> {
  const { rows } = await write<{ count: number }>(sql`/* countSavedReviewExperienceLinks */
    SELECT COUNT(*)::int AS count FROM (
      SELECT link.experience_post_id FROM review_experience_links link
      JOIN posts ON posts.id = link.experience_post_id
      WHERE link.review_post_id = ${reviewPostId} AND posts.deleted_at IS NULL
      ORDER BY link.experience_post_id ASC NULLS LAST
      LIMIT ${STORED_LINK_LIMIT}
    ) saved_links`)
  return rows[0]!.count
}

export async function getReviewLinkedExperiences(
  currentUser: PrivateUser | null,
  post: ReviewLinkPost,
  { isReviewAccessSettled = false } = {},
): Promise<ReviewLinkedExperience[] | undefined> {
  const options = { includeEditableLinks: false, isReviewAccessSettled }
  return (await readReviewLinkedExperiences(currentUser, post, options))?.linkedExperiences
}

async function readReviewLinkedExperiences(
  currentUser: PrivateUser | null,
  post: ReviewLinkPost,
  {
    includeEditableLinks,
    isReviewAccessSettled,
  }: { includeEditableLinks: boolean; isReviewAccessSettled: boolean },
) {
  if (
    post.post_type !== 'review' ||
    (!includeEditableLinks && post.clearance_status === 'rejected')
  )
    return undefined
  // Every caller admits the post first, so the review is not checked again for a reader the direct
  // filter would refuse (its author, or a moderator of the community that removed it), nor when the
  // caller's admission was itself a live read. Linked experiences keep the direct filter.
  const skipReviewFilter =
    includeEditableLinks ||
    isReviewAccessSettled ||
    (currentUser != null && currentUser.id === post.created_by_id)
  const viewer = {
    currentUserId: currentUser?.id ?? null,
    isModerationStaff: isModerationStaff(currentUser),
  }
  const { rows } = await write<
    ReviewLinkedExperience & { other_anonymity: boolean; archived: boolean }
  >(
    sql`/* getReviewLinkedExperiences */
      SELECT candidate_post.id, candidate_post.title,
        candidate_post.lingua_rs_detected_language,
        candidate_post.is_anonymous <> review.is_anonymous AS other_anonymity,
        candidate_post.archived_at IS NOT NULL AS archived
      FROM review_experience_links link
      JOIN posts review ON review.id = link.review_post_id
      JOIN posts review_access ON review_access.id = COALESCE(review.root_post_id, review.id)
      JOIN posts candidate_post ON candidate_post.id = link.experience_post_id
      JOIN posts access_post ON access_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
      WHERE link.review_post_id = ${post.id}
        AND (review.rejected_at IS NULL OR ${includeEditableLinks})
        AND candidate_post.created_by_id = review.created_by_id
        AND (candidate_post.is_anonymous = review.is_anonymous OR ${includeEditableLinks})
        AND (${skipReviewFilter} OR `
      .append(buildDirectPostEligibilityFilter('review', 'review_access', viewer))
      .append(sql`) AND `)
      .append(buildDirectPostEligibilityFilter('candidate_post', 'access_post', viewer))
      .append(sql` ORDER BY link.experience_post_id DESC LIMIT ${STORED_LINK_LIMIT}`),
  )
  const linkedExperiences: ReviewLinkedExperience[] = []
  const otherAnonymityExperiences: ReviewLinkedExperience[] = []
  const editableExperiences: ReviewLinkedExperience[] = []
  for (const { other_anonymity, archived, ...experience } of rows) {
    if (!other_anonymity) linkedExperiences.push(experience)
    if (includeEditableLinks && !archived) {
      const editable = other_anonymity ? otherAnonymityExperiences : editableExperiences
      editable.push(experience)
    }
  }
  const previews = await getExperienceSeriesPreviews(
    currentUser,
    linkedExperiences.map(experience => experience.id),
  )
  return {
    linkedExperiences: linkedExperiences.map(experience => {
      const seriesPreview = previews.get(experience.id)
      return seriesPreview ? { ...experience, series_preview: seriesPreview } : experience
    }),
    editableExperiences,
    otherAnonymityExperiences,
  }
}
