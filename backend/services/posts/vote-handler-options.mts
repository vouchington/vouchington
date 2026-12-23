import { getPostElectionVote, upsertPostElectionVotes } from '@services/elections-votes/post'
import { getPostByAnyCached } from './get-cached.mts'
import { canViewPostsBatch } from '@services/posts/check-privacy-access'
import type { Post } from './types.mts'
import {
  createVoteStatsNoopReconciler,
  type ElectionVoteMutationResult,
} from '@services/elections-votes/shared'
import { enqueueBulkUpdatePostElectionVoteStats } from '@queues/vote-aggregation/enqueues/elections'
import { getRouteAccessPost } from './route-access.mts'
import type {
  CreateVoteHandlerOptions,
  VoteAccessContext,
} from '@services/elections-votes/vote-handler-options'

export const postVoteOptions: CreateVoteHandlerOptions<
  ElectionVoteMutationResult,
  VoteAccessContext
> = {
  rateLimitPrefix: 'post-election-vote',
  routeKey: 'PUT:/api/v1/posts/:id/vote',
  requestContractOperation: 'PUT:/api/v1/posts/:id/vote',
  entityType: 'post',
  // Vote policy belongs to the actual target: a comment beneath a topic recommendation still
  // uses the ordinary sentiment ballot. Route access below deliberately resolves its root.
  getEntity: getPostByAnyCached,
  entityNotFoundMessage: 'Post not found',
  votePolicy: entity =>
    (entity as Post).post_type === 'topic_recommendation' ? 'recommendation' : 'sentiment',
  upsertVotes: upsertPostElectionVotes,
  getCurrentVote: getPostElectionVote,
  onNoop: createVoteStatsNoopReconciler(enqueueBulkUpdatePostElectionVoteStats),
  assertAccess: async (ctx: VoteAccessContext, currentUser, entity) => {
    const targetPost = entity as Post
    // Topic recommendations are directly voteable despite being blocked from ordinary post-route
    // access. A comment beneath one inherits that root's access, while keeping its own policy.
    const routeAccessPost =
      targetPost.post_type === 'topic_recommendation'
        ? targetPost
        : await getRouteAccessPost(targetPost)
    const commentRecommendationRoot =
      routeAccessPost === null && targetPost.root_post_id
        ? await getPostByAnyCached(targetPost.root_post_id)
        : null
    const accessPost =
      commentRecommendationRoot?.post_type === 'topic_recommendation'
        ? commentRecommendationRoot
        : routeAccessPost
    const visible = accessPost
      ? await canViewPostsBatch(currentUser, [targetPost, accessPost], {
          forVote: true,
          readOnly: false,
        })
      : new Map()
    ctx.assert(
      accessPost && visible.get(targetPost.id) && visible.get(accessPost.id),
      404,
      'Post not found',
    )
  },
}
