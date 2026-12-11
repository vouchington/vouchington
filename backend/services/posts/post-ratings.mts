import type { PrivateUser } from '@services/users/types'
import type { Post } from './types.mts'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { isUUID } from '@modules/utils'
import { getPostContentLimitsConfig } from '@services/post-content-limits'
import { currentUserCanUpdatePost } from './authorization.mts'
import { enqueueOnPostUpdated } from '@queues/entity-listeners/enqueues'
import { enqueueBulkEvaluateRssFeedDiscoverability } from '@queues/rss-feed-maintenance/enqueues/discoverability'
import { searchRssFeedIdsByTopicIds } from '@services/rss-feeds/search-by-topic-ids'
import { assertReviewTopicsAllowReviews } from './validate-review-topic-ratings.mts'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'
import { deletePostRatingRecord } from './post-ratings/delete.mts'
import { createPostRevision } from '@services/post-revisions'
import { recordPostPublicationChange } from '@services/post-publication'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import onError from '@modules/on-error'
import { lockDelegatedPostThread } from './delegated-write-locks.mts'
import { invalidatePostProofVerification } from './invalidate-proof-verification.mts'
import { runWithTransaction } from '@data-stores/psql/run-with-transaction'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import { postTypeCooldownApplies } from '@services/user-rate-limits/config'
import { assertPostingCooldown } from './create/posting-cooldown.mts'
import { throwPostWriteSerializationConflict } from './serialization-conflict.mts'

async function settlePostRatingEffects(postId: string, topicIds: string[]): Promise<void> {
  const entityAdmission = awaitReportedEnqueueAdmission(() => enqueueOnPostUpdated(postId))
  try {
    const rssFeedIds = await searchRssFeedIdsByTopicIds(topicIds)
    await awaitReportedEnqueueAdmission(() => enqueueBulkEvaluateRssFeedDiscoverability(rssFeedIds))
  } catch (err) {
    onError(new Error('Post-rating RSS discoverability preparation failed', { cause: err }))
  }
  await entityAdmission
}

async function assertRatingsNotAllSame(query: TransactionQuery, postId: string) {
  const { rows } = await query(sql`/* assertRatingsNotAllSame */
    SELECT COUNT(*) AS total, COUNT(DISTINCT rating) AS distinct_ratings
    FROM post_review_topic_ratings
    WHERE post_id = ${postId}
  `)
  const total = Number(rows[0].total)
  const distinctRatings = Number(rows[0].distinct_ratings)
  assert(
    total < 2 || distinctRatings > 1,
    422,
    'Ratings must not all be the same when comparing multiple topics',
  )
}

type NewPostRating = { topic_id: string; rating: number; order_index: number }

export async function addPostRating(
  user: PrivateUser,
  post: Post,
  input: NewPostRating,
  membershipPlan: ContributionLimitMembershipPlan = null,
) {
  assert(currentUserCanUpdatePost(user, post), 403, 'Forbidden')
  assert(post.post_type === 'review', 422, 'Post is not a review')
  assert(isUUID(input.topic_id), 422, 'Invalid topic_id')
  assert(
    Number.isInteger(input.rating) && input.rating >= 1 && input.rating <= 5,
    422,
    'Rating must be an integer between 1 and 5',
  )
  assert(
    Number.isInteger(input.order_index) && input.order_index >= 0,
    422,
    'order_index must be a non-negative integer',
  )
  const checkCooldown = postTypeCooldownApplies('review')
  await runWithTransaction(
    undefined,
    query => addPostRatingInTransaction(query, user, post, input, membershipPlan, checkCooldown),
    { serializable: checkCooldown },
  ).catch(throwPostWriteSerializationConflict)
  await settlePostRatingEffects(post.id, [input.topic_id])
}

async function addPostRatingInTransaction(
  query: TransactionQuery,
  user: PrivateUser,
  post: Post,
  input: NewPostRating,
  membershipPlan: ContributionLimitMembershipPlan,
  checkCooldown: boolean,
) {
  const { review_topic_ratings_max_items } = getPostContentLimitsConfig()
  await lockDelegatedPostThread(post.id, { query })
  await Promise.all([
    assertReviewTopicsAllowReviews([input.topic_id], { query }),
    assertRatingCountBelowLimit(query, post.id, review_topic_ratings_max_items),
  ])
  try {
    await write(
      sql`/* addPostRating */
        INSERT INTO post_review_topic_ratings (post_id, topic_id, rating, order_index)
        VALUES (${post.id}, ${input.topic_id}, ${input.rating}, ${input.order_index})
      `,
      { query },
    )
  } catch (err) {
    const pgError = err as { code?: string }
    if (pgError.code === '23505') throw createHttpError(409, 'Rating for this topic already exists')
    if (pgError.code === '23503') throw createHttpError(422, 'Topic not found')
    throw err
  }
  if (checkCooldown && post.created_by_id) {
    await assertPostingCooldown(user, membershipPlan, {
      authorId: post.created_by_id,
      postId: post.id,
      postType: 'review',
      addedRatingTopicId: input.topic_id,
      query,
      rootId: null,
    })
  }
  // ast-grep-ignore: no-three-sequential-awaits -- validate the rating before invalidating verification and recording the revision and publication.
  await assertRatingsNotAllSame(query, post.id)
  await invalidatePostProofVerification(post.id, { query })
  await createPostRevision(
    post.id,
    'update',
    { review_topic_ratings: { before: [], after: [input.topic_id] } },
    user.id,
    { query },
  )
  await recordPostPublicationChange(query, {
    scope: { type: 'post', postId: post.id },
    reason: 'post_ratings_changed',
    impactedTopicIds: [input.topic_id],
  })
}

async function assertRatingCountBelowLimit(
  query: TransactionQuery,
  postId: string,
  maxItems: number,
) {
  const { rows } = await query(sql`/* assertRatingCountBelowLimit */
    SELECT COUNT(*)::int AS total
    FROM post_review_topic_ratings
    WHERE post_id = ${postId}
  `)
  assert(
    Number(rows[0].total) < maxItems,
    422,
    `Review topic ratings must not exceed ${maxItems} items`,
  )
}

export async function updatePostRating(
  user: PrivateUser,
  post: Post,
  topicId: string,
  changes: { rating?: number; order_index?: number },
) {
  assert(currentUserCanUpdatePost(user, post), 403, 'Forbidden')
  assert(post.post_type === 'review', 422, 'Post is not a review')
  assert(isUUID(topicId), 422, 'Invalid topic_id')
  assert(
    changes.rating !== undefined || changes.order_index !== undefined,
    422,
    'No changes provided',
  )
  if (changes.rating !== undefined) {
    assert(
      Number.isInteger(changes.rating) && changes.rating >= 1 && changes.rating <= 5,
      422,
      'Rating must be an integer between 1 and 5',
    )
  }
  if (changes.order_index !== undefined) {
    assert(
      Number.isInteger(changes.order_index) && changes.order_index >= 0,
      422,
      'order_index must be a non-negative integer',
    )
  }

  await using query = await beginTransaction()
  await lockDelegatedPostThread(post.id, { query })
  const updateQuery = sql`/* updatePostRating */ UPDATE post_review_topic_ratings SET`
  if (changes.rating !== undefined && changes.order_index !== undefined) {
    updateQuery.append(sql` rating = ${changes.rating}, order_index = ${changes.order_index}`)
  } else if (changes.rating !== undefined) {
    updateQuery.append(sql` rating = ${changes.rating}`)
  } else {
    updateQuery.append(sql` order_index = ${changes.order_index}`)
  }
  updateQuery.append(sql` WHERE post_id = ${post.id} AND topic_id = ${topicId}
    RETURNING old.rating IS DISTINCT FROM new.rating AS rating_changed`)
  const { rows } = await write<{ rating_changed: boolean }>(updateQuery, { query })
  assert(rows[0], 404, 'Rating not found')
  if (rows[0].rating_changed) await invalidatePostProofVerification(post.id, { query })

  // ast-grep-ignore: no-three-sequential-awaits -- assertRatingsNotAllSame must reject invalid rating state before createPostRevision writes its audit and publication capture records the accepted ratings.
  await assertRatingsNotAllSame(query, post.id)
  await createPostRevision(
    post.id,
    'update',
    { review_topic_ratings: { before: [topicId], after: [topicId] } },
    user.id,
    { query },
  )
  await recordPostPublicationChange(query, {
    scope: { type: 'post', postId: post.id },
    reason: 'post_ratings_changed',
    impactedTopicIds: [topicId],
  })
  await query.commit()
  await settlePostRatingEffects(post.id, [topicId])
}
export async function deletePostRating(user: PrivateUser, post: Post, topicId: string) {
  assert(currentUserCanUpdatePost(user, post), 403, 'Forbidden')
  assert(post.post_type === 'review', 422, 'Post is not a review')
  assert(isUUID(topicId), 422, 'Invalid topic_id')
  await deletePostRatingRecord(user.id, post.id, topicId)
  await settlePostRatingEffects(post.id, [topicId])
}
