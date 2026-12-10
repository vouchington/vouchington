import type { PrivateUser } from '@services/users/types'
import type { Post } from './types.mts'
import type { CommunityMemberRole } from '@services/communities/types'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { enqueueOnPostDeleted } from '@queues/entity-listeners/enqueues'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import {
  currentUserCanDeletePost,
  loadWritablePost,
  assertDelegatedPostActorActive,
} from './authorization.mts'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import { createPostRevision } from '@services/post-revisions'
import { dismissPendingReportsForDeletedEntity } from '@services/moderation-reports/dismiss-deleted'
import { dismissPendingDisputesForDeletedReview } from '@services/review-disputes/resolve'
import { recordModeratorAction } from '@services/moderator-actions'
import { recordPostPublicationChange } from '@services/post-publication'
import { retirePostImagePlacements } from './image-placements.mts'
import { repairFailedImageDeliveryMutation } from '@services/media-delivery-safety'
import { lockDelegatedPostThread } from './delegated-write-locks.mts'
import onError from '@modules/on-error'
import { runSequentially } from '@modules/utils/run-sequentially'
import { rearmNextPostBanEvasionEmbedding } from './ban-evasion-embeddings.mts'
import { isPostProofLegalHoldError } from './proof-access.mts'
import { prepareExpiredPostProofRemoval } from './proof-expiry.mts'
import { getPostByAny } from './get.mts'
import { getModerationSystemUserId } from '@services/users/system-users'

export const deletePost = async (
  deleter: PrivateUser,
  post: Post,
  options?: { communityMemberRole?: CommunityMemberRole | null; delegated?: boolean },
) => {
  assert(currentUserCanDeletePost(deleter, post, options), 403, 'Forbidden')
  await deletePostWithSideEffects(deleter.id, post, options?.delegated ? deleter : undefined)
}

export async function expirePostProofRequest(postId: string, reportId: string): Promise<boolean> {
  const post = await getPostByAny(postId, { readOnly: false })
  if (!post) return false
  const systemUserId = await getModerationSystemUserId()
  return deletePostWithSideEffects(systemUserId, post, undefined, reportId)
}

async function deletePostWithSideEffects(
  deleterId: string,
  post: Post,
  delegatedActor?: PrivateUser,
  expiredProofReportId?: string,
): Promise<boolean> {
  try {
    await using query = await beginTransaction()
    if (
      expiredProofReportId &&
      !(await prepareExpiredPostProofRemoval(query, post.id, expiredProofReportId, deleterId))
    ) {
      return false
    }
    let rowCount: number | null = null
    await runSequentially([
      async () => {
        if (delegatedActor) await assertDelegatedPostActorActive(delegatedActor.id, { query })
      },
      async () => {
        if (delegatedActor) {
          await lockDelegatedPostThread(query, post.id)
          await loadWritablePost(delegatedActor, post.id, 'delete', { query })
        }
      },
      async () => {
        const result = await query(
          `/* deletePost */
      UPDATE posts
      SET deleted_at = CURRENT_TIMESTAMP, deleted_by_id = $1
      WHERE id = $2 AND deleted_at IS NULL
        AND (
          NOT $3::boolean OR EXISTS (
            SELECT 1 FROM users actor
            WHERE actor.id = $1 AND actor.deleted_at IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM user_suspensions suspension
                WHERE suspension.user_id = actor.id AND suspension.lifted_at IS NULL
              )
          )
        )
    `,
          [deleterId, post.id, Boolean(delegatedActor)],
        )
        rowCount = result.rowCount
        assert(!delegatedActor || rowCount === 1, 401, 'Delegated post deletion was not applied')
      },
    ])
    if ((rowCount ?? 0) > 0) {
      await runSequentially([
        () => rearmNextPostBanEvasionEmbedding(query, post.id),
        () => retirePostImagePlacements(post.id, query),
        () =>
          createPostRevision(
            post.id,
            'delete',
            { deleted_at: { before: null, after: 'now' } },
            deleterId,
            { query },
          ),
        () =>
          recordPostPublicationChange(query, {
            scope: { type: 'post', postId: post.id },
            reason: 'post_deleted',
            impactedPostIds: [post.id],
            footprint: {
              priorAuthorUserId: post.created_by_id ?? undefined,
              priorCommunityId: post.community_id ?? undefined,
              priorRootId: post.root_post_id ?? undefined,
              priorPostSlug: post.slug ?? undefined,
            },
          }),
      ])
    }
    if (expiredProofReportId) await settleDeletedPostModeration(deleterId, post, query)
    await query.commit()
  } catch (err) {
    if (isPostProofLegalHoldError(err)) throw createHttpError(409, 'Post is under legal hold')
    await repairFailedImageDeliveryMutation({ postIds: [post.id] }).catch(onError)
    throw err
  }

  const admission = awaitReportedEnqueueAdmission(() => enqueueOnPostDeleted(post.id))
  if (!expiredProofReportId) await settleDeletedPostModeration(deleterId, post)
  await admission
  return true
}

async function settleDeletedPostModeration(
  deleterId: string,
  post: Post,
  query?: TransactionQuery,
) {
  const options = query ? { query } : undefined
  await runSequentially([
    () =>
      dismissPendingReportsForDeletedEntity(
        post.post_type === 'comment' ? 'comment' : 'post',
        post.id,
        options,
      ),
    async () => {
      if (deleterId !== post.created_by_id) {
        await recordModeratorAction(
          deleterId,
          {
            actionType: 'remove',
            communityId: post.community_id ?? null,
            postId: post.id,
          },
          options,
        )
      }
    },
  ])
  if (post.post_type === 'review') {
    await dismissPendingDisputesForDeletedReview(post.id, options)
  }
}
