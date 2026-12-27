import { actionPendingPostReports } from '@services/moderation-reports/close-pending'
import { createPostRemovedNotification } from '@services/notifications/create-post-removed-notification'
import { unpublishOnDelete } from '@services/communities/publications/unpublish-on-delete'
import type { PrivateUser } from '@services/users/types'
import type { Post } from './types.mts'
import type { CommunityMemberRole } from '@services/communities/types'
import { caches } from '@services/entity-cache/caches'
import { beginTransaction, registerPostCommitAction } from '@data-stores/psql'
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
import { dismissPendingReportsForDeletedEntity } from '@services/moderation-reports/resolve'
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

export const deletePost = async (
  deleter: PrivateUser,
  post: Post,
  options?: {
    communityMemberRole?: CommunityMemberRole | null
    delegated?: boolean
    expectedRemoved?: boolean
  },
) => {
  assert(currentUserCanDeletePost(deleter, post, options), 403, 'Forbidden')
  const moderation = deleter.id !== post.created_by_id
  try {
    await using query = await beginTransaction()
    let unpublished = false
    let notifyAuthor = false
    let rowCount: number | null = null
    await runSequentially([
      async () => {
        if (options?.delegated) await assertDelegatedPostActorActive(deleter.id, { query })
      },
      async () => {
        if (options?.delegated) {
          await lockDelegatedPostThread(post.id, { query })
          await loadWritablePost(deleter, post.id, 'delete', { query })
        }
      },
      async () => {
        if (moderation && post.community_id && post.post_type !== 'comment') {
          unpublished = await unpublishOnDelete(
            query,
            deleter.id,
            post.community_id,
            post.id,
            options?.delegated ?? false,
            options?.expectedRemoved ?? false,
          )
          if (unpublished) return
        }
        const result = await query<{ notify_author: boolean }>(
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
      RETURNING $4::boolean AND approved_at IS NOT NULL AND CASE
        WHEN post_type <> 'comment' THEN community_id IS NULL
        ELSE EXISTS (
          SELECT 1 FROM posts root
          LEFT JOIN community_post_reviews review ON review.post_id = root.id
          WHERE root.id = posts.root_post_id AND root.approved_at IS NOT NULL
            AND (root.community_id IS NULL OR review.approved_at IS NOT NULL
              OR review.automod_action = 'hold')
        )
      END AS notify_author
    `,
          [deleter.id, post.id, options?.delegated ?? false, moderation],
        )
        notifyAuthor = result.rows[0]?.notify_author ?? false
        rowCount = result.rowCount
        assert(
          !options?.delegated || rowCount === 1,
          401,
          'Delegated post deletion was not applied',
        )
      },
    ])
    if (unpublished) {
      await query.commit()
      return 'removed_from_community' as const
    }
    if ((rowCount ?? 0) > 0) {
      if (post.post_type === 'experience') {
        registerPostCommitAction(query, async () => {
          await caches.experience_series_membership.delete(post.id)
        })
      }
      await runSequentially([
        async () => {
          if (!moderation) return
          await actionPendingPostReports(
            query,
            post.id,
            deleter.id,
            'deletion',
            options?.delegated ? 'agent' : 'staff_or_user',
          )
          if (notifyAuthor && post.created_by_id)
            await createPostRemovedNotification(post.created_by_id, post.id, {
              query,
              deleted: post.post_type === 'comment' ? 'comment' : 'post',
              communityId: post.community_id ?? null,
            })
          await recordModeratorAction(
            deleter.id,
            { actionType: 'remove', communityId: post.community_id ?? null, postId: post.id },
            { query },
          )
        },
        () => rearmNextPostBanEvasionEmbedding(query, post.id),
        () => retirePostImagePlacements(post.id, query),
        () =>
          createPostRevision(
            post.id,
            'delete',
            { deleted_at: { before: null, after: 'now' } },
            deleter.id,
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
    await query.commit()
  } catch (err) {
    if (isPostProofLegalHoldError(err)) throw createHttpError(409, 'Post is under legal hold')
    await repairFailedImageDeliveryMutation({ postIds: [post.id] }).catch(onError)
    throw err
  }

  const admission = awaitReportedEnqueueAdmission(() => enqueueOnPostDeleted(post.id))
  if (!moderation)
    await dismissPendingReportsForDeletedEntity(
      post.post_type === 'comment' ? 'comment' : 'post',
      post.id,
    )
  if (post.post_type === 'review') {
    await dismissPendingDisputesForDeletedReview(post.id)
  }
  await admission
  return 'deleted' as const
}
