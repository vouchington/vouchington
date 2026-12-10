import { assertManualCategoryInputLimit } from '@services/tag-limits'
import { validateCreatePostUrl } from './validation-url.mts'
import type { PrivateUser } from '@services/users/types'
import type { CreatePostInput, PostType } from '../types.mts'
import assert from 'http-assert'
import { validateExperienceSubmission } from '@services/experiences/validate-submission'
import { getTopicsByAnyBatch } from '@services/topics/get-batch'
import type { Topic } from '@services/topics/types'
import { getPostContentLimitsConfig } from '@services/post-content-limits'
import { validatePostImageInputs } from '../image-input-validation.mts'
import { assertValidPostAudience } from '../audience.mts'
import { assertValidReviewContent } from '../validate-review-content.mts'
import { assertOfficialAccountCanCreatePost } from '../authorization.mts'
import { isUUID } from '@modules/utils'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import type { QueryOptions } from '@data-stores/psql/types'
import { assertCanCreateAdminOnlyPostType } from './admin-only-post-type.mts'
import { validatePostCategories } from './validation-categories.mts'
import { assertReviewExperienceLinkInput } from '../review-experience-links.mts'

export { validatePostCategories } from './validation-categories.mts'

export type CreatePostDefaults = {
  broadcast: NonNullable<CreatePostInput['broadcast']>
  isAnonymous: boolean
  postType: NonNullable<CreatePostInput['post_type']>
  privacy: NonNullable<CreatePostInput['privacy']>
}

const POST_TYPES = new Set<PostType>([
  'discussion',
  'review',
  'experience',
  'topic_recommendation',
  'comment',
  'story',
  'link',
  'article',
  'blog_post',
])
export function isSupportedPostType(value: unknown): value is PostType {
  return typeof value === 'string' && POST_TYPES.has(value as PostType)
}

export async function validateCreatePostInput(
  creator: PrivateUser,
  updates: CreatePostInput,
  membershipPlan: ContributionLimitMembershipPlan,
  options: QueryOptions = {},
): Promise<CreatePostDefaults> {
  assert(creator, 422, 'Creator is required')
  if (Array.isArray(updates.categories)) assertManualCategoryInputLimit(updates.categories.length)
  updates.post_type ||= 'discussion'
  const postType = updates.post_type
  assert(isSupportedPostType(postType), 422, 'Unsupported post_type')
  assertReviewExperienceLinkInput(postType, updates.review_experience_ids)
  assert(
    updates.follow_up_to_post_id === undefined ||
      (postType === 'experience' && isUUID(updates.follow_up_to_post_id)),
    422,
    'follow_up_to_post_id must identify an experience post',
  )
  assert(
    postType === 'review' || updates.review_topic_ratings === undefined,
    422,
    'review_topic_ratings is only allowed for review posts',
  )
  assert(postType !== 'topic_recommendation', 422, 'Use the dedicated recommendation workflow')
  assert(postType !== 'story', 422, 'Use the dedicated story post creation flow')
  assertCanCreateAdminOnlyPostType(creator, postType)
  await validateCreatePostUrl(updates, options)
  assertOfficialAccountCanCreatePost(creator, postType)
  const { topicIds: experienceTopicIds, loadedTopics } = await validateStructuredData(
    updates,
    postType,
    options,
  )
  const defaults = getAudienceDefaults(creator, updates, postType)
  assertValidPostAudience(defaults.broadcast, defaults.privacy)
  if (updates.images?.length) {
    await validatePostImageInputs(
      updates.images,
      creator.id,
      creator.roles.includes('administrator'),
    )
  }
  if (postType === 'review' && !creator.roles.includes('administrator')) {
    assertValidReviewContent(updates.markdown ?? '')
  }
  await validatePostCategories(creator, membershipPlan, updates, {
    experienceTopicIds,
    loadedTopics,
    queryOptions: options,
  })
  const removedCommunityIds = (updates as { community_ids?: unknown }).community_ids
  assert(removedCommunityIds === undefined, 422, 'community_ids is no longer supported')
  assert(
    updates.declared_language == null || typeof updates.declared_language === 'string',
    422,
    'declared_language must be a string or null',
  )
  return defaults
}

async function validateStructuredData(
  updates: CreatePostInput,
  postType: NonNullable<CreatePostInput['post_type']>,
  options: QueryOptions,
): Promise<{
  topicIds: ReadonlySet<string>
  loadedTopics: ReadonlyMap<string, Topic | null | undefined>
}> {
  if (postType !== 'experience') {
    assert(
      updates.subject_individual_id === undefined,
      422,
      'Experience subject requires an experience post',
    )
    assert(
      updates.experience_template_key === undefined,
      422,
      'experience_template_key is only allowed for experience posts',
    )
    assert(
      updates.structured_data === undefined,
      422,
      'structured_data is only allowed for experience posts',
    )
    return { topicIds: new Set(), loadedTopics: new Map() }
  }
  assert(
    updates.subject_individual_id === undefined || isUUID(updates.subject_individual_id),
    422,
    'Invalid experience subject',
  )
  const { experience_topic_ids_max_items } = getPostContentLimitsConfig()
  const topicIds = validateExperienceSubmission(
    updates.experience_template_key,
    updates.structured_data,
    experience_topic_ids_max_items,
  )
  // Read valid category identifiers alongside experience topics without moving category errors
  // ahead of structured-data, audience, image, or review validation.
  const categoryIds = Array.isArray(updates.categories)
    ? updates.categories.flatMap(category =>
        category && category.type === 'topic' && isUUID(category.topic_id)
          ? [category.topic_id]
          : [],
      )
    : []
  const lookupIds = [...new Set([...topicIds, ...categoryIds])]
  const topics = await getTopicsByAnyBatch(lookupIds, options)
  const loadedTopics = new Map(lookupIds.map((id, index) => [id, topics[index]]))
  for (const topicId of topicIds)
    assert(loadedTopics.get(topicId), 422, `Topic not found: ${topicId}`)
  assert(
    updates.experience_template_key == null ||
      loadedTopics.get(topicIds[0])?.experience_template_key === updates.experience_template_key,
    422,
    'The experience template must match the primary topic',
  )

  return { topicIds: new Set(topicIds), loadedTopics }
}

function getAudienceDefaults(
  creator: PrivateUser,
  updates: CreatePostInput,
  postType: NonNullable<CreatePostInput['post_type']>,
): CreatePostDefaults {
  let broadcast = updates.broadcast
  let privacy = updates.privacy
  if (postType === 'comment') {
    broadcast = 'everyone'
    privacy = 'public'
  } else if (broadcast === undefined || privacy === undefined) {
    broadcast ??= creator.default_post_broadcast
    privacy ??= creator.default_post_privacy
  }
  return {
    broadcast: broadcast ?? 'everyone',
    isAnonymous: updates.is_anonymous ?? false,
    postType,
    privacy: privacy ?? 'public',
  }
}
