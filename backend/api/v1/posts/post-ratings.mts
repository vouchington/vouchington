import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { isUUID } from '@modules/utils'
import { addPostRating, updatePostRating, deletePostRating } from '@services/posts/post-ratings'
import { replacePostRatings } from '@services/posts/post-ratings/replace'
import {
  getAuthorizedPostContributionMembershipPlan,
  loadPostRatingTarget,
} from '@services/posts/authorization'
import {
  assertPostRatingOrderIndex,
  assertPostRatingTopicId,
  assertPostRatingValue,
} from '@services/posts/post-rating-target'
import { assertNotSuspended } from '@services/users'
import { assertWithinContributionActionLimit } from '@services/contribution-gating/limits'
import {
  parseJsonBody,
  requireAuth,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'

type CreatePostRatingBody = {
  topic_id: string
  rating: number
  order_index: number
}

type UpdatePostRatingBody = {
  rating?: number
  order_index?: number
}

type ReplacePostRatingsBody = {
  ratings: CreatePostRatingBody[]
  expected_ratings: CreatePostRatingBody[]
}

function normalizeRatingTopicId(rating: CreatePostRatingBody): CreatePostRatingBody {
  return { ...rating, topic_id: rating.topic_id.toLowerCase() }
}

app.route('/api/v1/posts/:idOrSlug/ratings').put(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'PUT:/api/v1/posts/:idOrSlug/ratings')
  assertNotSuspended(currentUser)
  const membershipPlan = await getAuthorizedPostContributionMembershipPlan(currentUser)
  const post = await loadPostRatingTarget(currentUser, ctx.params.idOrSlug!)
  const body = (await parseJsonBody(ctx, '1mb')) as ReplacePostRatingsBody
  validateRequestContract(ctx, 'PUT:/api/v1/posts/:idOrSlug/ratings', { body, path: ctx.params })
  await assertWithinContributionActionLimit(currentUser, membershipPlan, 'post_rating')
  await replacePostRatings(
    currentUser,
    post,
    body.ratings.map(normalizeRatingTopicId),
    body.expected_ratings.map(normalizeRatingTopicId),
    membershipPlan,
  )
  ctx.setStatus(204)
})

app.route('/api/v1/posts/:idOrSlug/ratings').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/posts/:idOrSlug/ratings')
  assertNotSuspended(currentUser)
  const membershipPlan = await getAuthorizedPostContributionMembershipPlan(currentUser)

  const post = await loadPostRatingTarget(currentUser, ctx.params.idOrSlug!)

  const body = (await parseJsonBody(ctx, '1mb')) as CreatePostRatingBody
  validateRequestContract(ctx, 'POST:/api/v1/posts/:idOrSlug/ratings', {
    body,
    path: ctx.params,
  })
  const { topic_id, rating, order_index } = body
  assertPostRatingTopicId(topic_id)
  assertPostRatingValue(rating)
  assertPostRatingOrderIndex(order_index)
  await assertWithinContributionActionLimit(currentUser, membershipPlan, 'post_rating')

  await addPostRating(currentUser, post, { topic_id, rating, order_index }, membershipPlan)
  ctx.setStatus(204)
})

app.route('/api/v1/posts/:idOrSlug/ratings/:topicId').patch(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'PATCH:/api/v1/posts/:idOrSlug/ratings/:topicId')
  assertNotSuspended(currentUser)
  const membershipPlan = await getAuthorizedPostContributionMembershipPlan(currentUser)

  const post = await loadPostRatingTarget(currentUser, ctx.params.idOrSlug!)
  ctx.assert(isUUID(ctx.params.topicId!), 422, 'Invalid topic_id')

  const body = (await parseJsonBody(ctx, '1mb')) as UpdatePostRatingBody
  validateRequestContract(ctx, 'PATCH:/api/v1/posts/:idOrSlug/ratings/:topicId', {
    body,
    path: ctx.params,
  })
  const { rating, order_index } = body
  ctx.assert(
    rating !== undefined || order_index !== undefined,
    422,
    'At least one of rating or order_index must be provided',
  )
  if (rating !== undefined) assertPostRatingValue(rating)
  if (order_index !== undefined) assertPostRatingOrderIndex(order_index)
  await assertWithinContributionActionLimit(currentUser, membershipPlan, 'post_rating')

  await updatePostRating(currentUser, post, ctx.params.topicId!, {
    rating: typeof rating === 'number' ? rating : undefined,
    order_index: typeof order_index === 'number' ? order_index : undefined,
  })
  ctx.setStatus(204)
})

app.route('/api/v1/posts/:idOrSlug/ratings/:topicId').delete(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'DELETE:/api/v1/posts/:idOrSlug/ratings/:topicId')
  assertNotSuspended(currentUser)

  const post = await loadPostRatingTarget(currentUser, ctx.params.idOrSlug!)
  validateRequestContract(ctx, 'DELETE:/api/v1/posts/:idOrSlug/ratings/:topicId', {
    path: ctx.params,
  })
  const topicId = validateUUIDParam(ctx, 'topicId')

  await deletePostRating(currentUser, post, topicId)
  ctx.setStatus(204)
})
