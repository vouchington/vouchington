import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import type { PrivateUser } from '@services/users/types'
import type { CreatePostInput } from '../types.mts'
import type { CommunityPostReview } from '@services/communities/types'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { createPostSlug } from '../slugs.mts'
import {
  assertReviewTopicsAllowReviews,
  assertValidReviewTopicRatings,
} from '../validate-review-topic-ratings.mts'
import { insertPostExperienceTopics } from '../experience-topics.mts'
import {
  createCommunityPostReview,
  type PreloadedNewPostCommunityReview,
} from '@services/communities/publications/add'
import { createPostRevision, computePostChanges } from '@services/post-revisions'
import { syncPostHashtagCategoriesInTransaction } from '../hashtags.mts'
import { syncPostExplicitTopicCategoriesInTransaction } from '../explicit-topic-categories.mts'
import { castPostCategoryVotesInTransaction } from '../hashtag-votes.mts'
import { syncPostImagePlacements } from '../image-placements.mts'

export async function applyPostTransactionSideEffects({
  communityReviewApprovalRequired,
  creator,
  moderationInput,
  options,
  post,
  postType,
  updates,
}: {
  communityReviewApprovalRequired?: boolean
  creator: PrivateUser
  moderationInput?: PreloadedNewPostCommunityReview['moderationInput']
  options: { query: TransactionQuery }
  post: { id: string; community_id?: string | null; title: string | null }
  postType: NonNullable<CreatePostInput['post_type']>
  updates: CreatePostInput
}): Promise<{
  communityReviews: CommunityPostReview[]
}> {
  if (postType === 'review') assertValidReviewTopicRatings(updates.review_topic_ratings)
  const newPostOptions = { ...options, isNewPost: true }
  const [syncedHashtags, explicitTopicIds] = await Promise.all([
    syncPostHashtagCategoriesInTransaction(creator, post.id, updates, newPostOptions),
    syncPostExplicitTopicCategoriesInTransaction(post.id, updates.categories, newPostOptions),
  ])
  // assertCommunityPostTopicsNotMuted(..., 'unfinalized') checks only post_explicit_topic_categories
  // and post_topic_alias_sources.
  const skipMutedTopicsCheck = explicitTopicIds.length === 0 && !syncedHashtags.hasHashtagSources
  const communityReview =
    postType !== 'comment' && post.community_id
      ? createCommunityPostReview(
          creator,
          post.id,
          post.community_id,
          options,
          'unfinalized',
          communityReviewApprovalRequired !== undefined && moderationInput !== undefined
            ? {
                requiresApproval: communityReviewApprovalRequired,
                skipMutedTopicsCheck,
                moderationInput,
              }
            : undefined,
        )
      : Promise.resolve(null)
  const changes = computePostChanges(null, post)
  const [, , , , review] = await Promise.all([
    insertReviewRatings({ options, postId: post.id, postType, updates }),
    insertExperienceTopics({ options, postId: post.id, postType, updates }),
    typeof updates.slug === 'string' || updates.title
      ? createPostSlug(post, updates.slug, options)
      : Promise.resolve(),
    insertImages({ options, postId: post.id, updates }),
    communityReview,
    createPostRevision(post.id, 'create', changes, creator.id, options),
  ])
  const experienceTopicIds =
    postType === 'experience' ? (updates.structured_data as { topic_ids: string[] }).topic_ids : []
  const topicIds = [...new Set([...explicitTopicIds, ...experienceTopicIds])]
  await castPostCategoryVotesInTransaction(options.query, creator, post.id, creator.id, {
    newPost: {
      activeAliasRelations: syncedHashtags.aliasRelations,
      existingTopicRelations: syncedHashtags.topicRelations,
      topicIds,
      topicOwnerIsActive: true,
    },
  })
  return { communityReviews: review ? [review] : [] }
}

async function insertReviewRatings({
  options,
  postId,
  postType,
  updates,
}: {
  options: QueryOptions
  postId: string
  postType: string
  updates: CreatePostInput
}): Promise<void> {
  if (postType !== 'review') return
  const ratings = updates.review_topic_ratings
  assertValidReviewTopicRatings(ratings)
  const topicIds = ratings.map(r => r.topic_id)
  await assertReviewTopicsAllowReviews(topicIds)
  await write(
    sql`/* createPost:reviewRatings */
      INSERT INTO post_review_topic_ratings (post_id, topic_id, rating, order_index)
      SELECT ${postId}, topic_id, rating, order_index
      FROM UNNEST(
        ${topicIds}::uuid[],
        ${ratings.map(r => r.rating)}::smallint[],
        ${ratings.map((_, i) => i)}::int[]
      ) AS t(topic_id, rating, order_index)
    `,
    options,
  )
}

async function insertExperienceTopics({
  options,
  postId,
  postType,
  updates,
}: {
  options: QueryOptions
  postId: string
  postType: string
  updates: CreatePostInput
}): Promise<void> {
  if (postType !== 'experience') return
  const dpTopicIds = (updates.structured_data as { topic_ids: string[] }).topic_ids
  await insertPostExperienceTopics(postId, dpTopicIds, options)
}

async function insertImages({
  options,
  postId,
  updates,
}: {
  options: { query: TransactionQuery }
  postId: string
  updates: CreatePostInput
}): Promise<void> {
  if (!updates.images?.length) return
  await write(
    sql`/* createPost:images */
      INSERT INTO post_images (post_id, image_id, order_index, caption)
      SELECT ${postId}, image_id, order_index, caption
      FROM UNNEST(
        ${updates.images.map(img => img.image_id)}::uuid[],
        ${updates.images.map(img => img.order_index)}::int[],
        ${updates.images.map(img => img.caption?.trim() ?? '')}::text[]
      ) AS t(image_id, order_index, caption)
    `,
    options,
  )
  await syncPostImagePlacements(
    postId,
    updates.images.map(image => image.image_id),
    options.query,
  )
}
