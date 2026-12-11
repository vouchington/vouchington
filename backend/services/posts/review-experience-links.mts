import { write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import {
  getPostContentLimitsConfig,
  POST_CONTENT_LIMITS_MAX_VALUES,
} from '@services/post-content-limits'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { isModerationStaff, type PrivateUser } from '@services/users'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import type { Post, PostType } from './types.mts'
import { getExperienceSeriesPreviews } from './experience-series-read.mts'

const STORED_LINK_LIMIT = POST_CONTENT_LIMITS_MAX_VALUES.review_experience_links_max_items

export function assertReviewExperienceLinkInput(postType: PostType, ids: unknown): void {
  if (ids === undefined) return
  assert(postType === 'review', 422, 'Only reviews can link experiences')
  assert(Array.isArray(ids), 422, 'Invalid linked experience IDs')
  assert(ids.length <= STORED_LINK_LIMIT, 422, 'Too many linked experiences')
  const supplied: unknown[] = ids
  assert(
    supplied.every((id): id is string => typeof id === 'string' && isUUID(id)),
    422,
    'Invalid linked experience IDs',
  )
  assert(
    new Set(supplied.map(id => id.toLowerCase())).size === supplied.length,
    422,
    'Duplicate linked experiences',
  )
}

export async function replaceReviewExperienceLinks(
  currentUser: PrivateUser,
  reviewPostId: string,
  isAnonymous: boolean,
  ids: string[],
  options: QueryOptions,
): Promise<void> {
  const { review_experience_links_max_items: maxLinks } = getPostContentLimitsConfig()
  const { id: currentUserId } = currentUser
  const viewer = { currentUserId, isModerationStaff: isModerationStaff(currentUser) }
  // Preserve archived links and links outside the editor's selected anonymity or view.
  await write(
    sql`/* replaceReviewExperienceLinks.delete */ DELETE FROM review_experience_links
      WHERE (review_post_id, experience_post_id) IN (
        SELECT link.review_post_id, link.experience_post_id
        FROM review_experience_links link
        JOIN posts candidate_post ON candidate_post.id = link.experience_post_id
        JOIN posts access_post ON access_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
        WHERE link.review_post_id = ${reviewPostId}
          AND NOT (link.experience_post_id = ANY(${ids}::uuid[]))
          AND (candidate_post.deleted_at IS NOT NULL OR
            (candidate_post.archived_at IS NULL AND candidate_post.is_anonymous = ${isAnonymous} AND `.append(
      buildDirectPostEligibilityFilter('candidate_post', 'access_post', viewer),
    ).append(sql`))
        ORDER BY link.experience_post_id ASC NULLS LAST
        LIMIT ${STORED_LINK_LIMIT}
      )`),
    options,
  )
  if (!ids.length) return
  const { rows } = await write<{ eligible_count: number; within_limit: boolean }>(
    sql`/* replaceReviewExperienceLinks.insert */
      WITH eligible AS (
        SELECT experience.post_id
        FROM experiences experience
        JOIN posts ON posts.id = experience.post_id
        WHERE experience.post_id = ANY(${ids}::uuid[])
          AND posts.created_by_id = ${currentUser.id}
          AND posts.is_anonymous = ${isAnonymous}
          AND posts.deleted_at IS NULL AND posts.archived_at IS NULL
      ), existing_links AS (
        SELECT experience_post_id AS post_id
        FROM review_experience_links
        WHERE review_post_id = ${reviewPostId}
        ORDER BY experience_post_id ASC NULLS LAST
        LIMIT ${STORED_LINK_LIMIT}
      ), resulting_links AS (
        SELECT post_id FROM existing_links
        UNION
        SELECT post_id FROM eligible
      ), capacity AS (
        SELECT COUNT(*) <= ${maxLinks} OR NOT EXISTS (
          SELECT post_id FROM eligible EXCEPT SELECT post_id FROM existing_links
        ) AS within_limit FROM resulting_links
      ), inserted AS (
        INSERT INTO review_experience_links (review_post_id, experience_post_id)
        SELECT ${reviewPostId}, post_id FROM eligible
        WHERE (SELECT within_limit FROM capacity)
        ORDER BY post_id ASC NULLS LAST
        ON CONFLICT (review_post_id, experience_post_id) DO NOTHING
      )
      SELECT (SELECT COUNT(*)::int FROM eligible) AS eligible_count, within_limit FROM capacity`,
    options,
  )
  assert(
    rows[0]?.eligible_count === ids.length,
    422,
    'Choose your own experiences with the same anonymity as the review',
  )
  assert(rows[0].within_limit, 422, `The review experience link limit is ${maxLinks}`)
}

type ReviewLinkPost = Pick<Post, 'id' | 'post_type' | 'clearance_status' | 'created_by_id'>

export function reviewExperienceSidecars(
  currentUser: PrivateUser | null,
  post: ReviewLinkPost,
  canUpdatePost: boolean,
) {
  const includeEditableLinks =
    post.post_type === 'review' && canUpdatePost && currentUser?.id === post.created_by_id
  const links = readReviewLinkedExperiences(currentUser, post, includeEditableLinks)
  return {
    review_linked_experiences: links.then(result => result?.linkedExperiences),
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
): Promise<ReviewLinkedExperience[] | undefined> {
  return (await readReviewLinkedExperiences(currentUser, post, false))?.linkedExperiences
}

async function readReviewLinkedExperiences(
  currentUser: PrivateUser | null,
  post: ReviewLinkPost,
  includeEditableLinks: boolean,
) {
  if (
    post.post_type !== 'review' ||
    (!includeEditableLinks && post.clearance_status === 'rejected')
  )
    return undefined
  const viewer = {
    currentUserId: currentUser?.id ?? null,
    isModerationStaff: isModerationStaff(currentUser),
  }
  const { rows } = await write<ReviewLinkedExperience & { other_anonymity: boolean }>(
    sql`/* getReviewLinkedExperiences */
      SELECT candidate_post.id, candidate_post.title,
        candidate_post.lingua_rs_detected_language,
        candidate_post.is_anonymous <> review.is_anonymous AS other_anonymity
      FROM review_experience_links link
      JOIN posts review ON review.id = link.review_post_id
      JOIN posts review_access ON review_access.id = COALESCE(review.root_post_id, review.id)
      JOIN posts candidate_post ON candidate_post.id = link.experience_post_id
      JOIN posts access_post ON access_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
      WHERE link.review_post_id = ${post.id}
        AND (review.rejected_at IS NULL OR ${includeEditableLinks})
        AND candidate_post.created_by_id = review.created_by_id
        AND (NOT ${includeEditableLinks} OR candidate_post.archived_at IS NULL)
        AND (candidate_post.is_anonymous = review.is_anonymous OR ${includeEditableLinks})
        AND (${includeEditableLinks} OR `
      .append(buildDirectPostEligibilityFilter('review', 'review_access', viewer))
      .append(sql`) AND `)
      .append(buildDirectPostEligibilityFilter('candidate_post', 'access_post', viewer))
      .append(sql` ORDER BY link.experience_post_id DESC LIMIT ${STORED_LINK_LIMIT}`),
  )
  const linkedExperiences: ReviewLinkedExperience[] = []
  const otherAnonymityExperiences: ReviewLinkedExperience[] = []
  for (const { other_anonymity, ...experience } of rows) {
    const matchingExperiences = other_anonymity ? otherAnonymityExperiences : linkedExperiences
    matchingExperiences.push(experience)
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
    otherAnonymityExperiences,
  }
}
