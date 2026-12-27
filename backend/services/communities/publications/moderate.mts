import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'
import { recordModeratorAction } from '@services/moderator-actions'
import {
  recordPublicationApprovedFeedback,
  recordPublicationRejectedFeedback,
  recordPublicationUnpublishedFeedback,
  type PublicationTrainingOptions,
} from './training-feedback.mts'
import { recordCommunityPublicationChange } from './publication-change.mts'
import { assertCommunityPublicationCanChange, assertPublicationModeratorAccess } from './access.mts'
import { assertNotBanned } from '../bans/get.mts'
import { overridePublication } from './platform-override.mts'
import { recordPublicationReviewChange } from './review-change.mts'
import { createReviewConflictError, parseReviewVersion } from './approval-content.mts'
import { moderatorReviewVersionSql } from './get.mts'

export { assertModeratorAccess } from './access.mts'
export { unpublishPost } from './unpublish.mts'

export { overridePublication } from './platform-override.mts'

export async function approvePublication(
  currentUser: PrivateUser,
  communityId: string,
  postId: string,
  options: PublicationTrainingOptions & { reviewVersion: string | undefined },
): Promise<void> {
  const access = await assertPublicationModeratorAccess(currentUser, communityId)
  if (access.isPlatformModerator) {
    await overridePublication(currentUser, communityId, postId, {
      action: 'approve',
      reasonCode: 'staff_approved',
      reviewVersion: options.reviewVersion,
    })
    return
  }
  const reviewVersion = parseReviewVersion(options.reviewVersion, 'approve')

  const publication = await assertCommunityPublicationCanChange(communityId, postId)
  assert(
    !publication.approved_at && !publication.rejected_at,
    409,
    'Community post review has already been reviewed',
  )
  assert(!publication.unpublished_at, 409, 'Community post has been unpublished')

  await using query = await beginTransaction()
  if (publication.submitted_by_id) {
    await assertNotBanned(communityId, publication.submitted_by_id, { query })
  }
  const { rowCount } = await write(
    sql`/* approvePublication */
      UPDATE community_post_reviews
      SET reviewed_at = CURRENT_TIMESTAMP,
          reviewed_by_id = ${currentUser.id},
          approved_at = CURRENT_TIMESTAMP,
          reviewed_content_sha256 =
            (SELECT llm_moderation_content_sha256 FROM posts WHERE id = ${postId})
      WHERE community_id = ${communityId}
        AND post_id = ${postId}
        AND approved_at IS NULL
        AND rejected_at IS NULL
        AND unpublished_at IS NULL
        AND platform_override_at IS NULL
        AND EXISTS (
          SELECT 1 FROM posts post
          WHERE post.id = ${postId} AND post.deleted_at IS NULL
            AND `.append(moderatorReviewVersionSql('post', 'community_post_reviews'))
      .append(sql` = ${reviewVersion}
        )`),
    { query },
  )
  if ((rowCount ?? 0) === 0)
    throw await createReviewConflictError(query, postId, reviewVersion, 'approve')
  await Promise.all([
    recordPublicationReviewChange(query, {
      communityId,
      postId,
      actorUserId: currentUser.id,
      action: 'approve',
    }),
    recordCommunityPublicationChange(query, communityId, postId),
  ])
  await query.commit()

  await recordPublicationApprovedFeedback({
    actorUserId: currentUser.id,
    communityId,
    postId,
    communityTrusted: Boolean(access.community.trusted_at),
    trainingEvidence: options.trainingEvidence ?? 'staff_or_user',
  })
  await recordModeratorAction(currentUser.id, { actionType: 'approve', communityId, postId })
  void enqueueRefreshTopHashtags()
}

export async function rejectPublication(
  currentUser: PrivateUser,
  communityId: string,
  postId: string,
  options: PublicationTrainingOptions & { reason?: string; reviewVersion: string | undefined },
): Promise<void> {
  const reason = options.reason?.trim() || undefined
  const access = await assertPublicationModeratorAccess(currentUser, communityId)
  if (access.isPlatformModerator) {
    await overridePublication(currentUser, communityId, postId, {
      action: 'reject',
      trainingEvidence: options.trainingEvidence,
      reasonCode: 'staff_rejected',
      privateNote: reason,
    })
    return
  }
  if (reason) assert(reason.length <= 1000, 422, 'Reason must be at most 1000 characters')
  const reviewVersion = parseReviewVersion(options.reviewVersion, 'reject')

  const publication = await assertCommunityPublicationCanChange(communityId, postId)
  assert(
    !publication.approved_at && !publication.rejected_at,
    409,
    'Community post review has already been reviewed',
  )
  assert(!publication.unpublished_at, 409, 'Community post has been unpublished')

  await using query = await beginTransaction()
  // A held post was public, so rejecting it is a removal: the row is written as published and then
  // removed by this moderator, which gives the author the removal notice and appeal. The version
  // keeps that to a moderator who was shown the hold.
  const { rows } = await write<{ removed: boolean }>(
    sql`/* rejectPublication */
      UPDATE community_post_reviews
      SET reviewed_at = CURRENT_TIMESTAMP,
          reviewed_by_id = ${currentUser.id},
          rejection_reason = ${reason ?? null},
          approved_at = CASE WHEN automod_action = 'hold' AND unpublished_at IS NULL
            THEN CURRENT_TIMESTAMP END,
          rejected_at = CASE WHEN automod_action = 'hold' AND unpublished_at IS NULL
            THEN NULL ELSE CURRENT_TIMESTAMP END,
          unpublished_at = CASE WHEN automod_action = 'hold' AND unpublished_at IS NULL
            THEN CURRENT_TIMESTAMP ELSE unpublished_at END,
          unpublished_by_id = CASE WHEN automod_action = 'hold' AND unpublished_at IS NULL
            THEN ${currentUser.id}::uuid ELSE unpublished_by_id END
      WHERE community_id = ${communityId}
        AND post_id = ${postId}
        AND approved_at IS NULL
        AND rejected_at IS NULL
        AND unpublished_at IS NULL
        AND platform_override_at IS NULL
        AND EXISTS (
          SELECT 1 FROM posts post
          WHERE post.id = ${postId} AND post.deleted_at IS NULL
            AND `
      .append(moderatorReviewVersionSql('post', 'community_post_reviews'))
      .append(
        sql` = ${reviewVersion}
        )
      RETURNING rejected_at IS NULL AS removed`,
      ),
    { query },
  )
  // Another moderator, Automod, the author or a platform override changed it after it was shown.
  if (!rows[0]) throw await createReviewConflictError(query, postId, reviewVersion, 'reject')
  const removed = rows[0].removed
  await recordPublicationReviewChange(query, {
    communityId,
    postId,
    actorUserId: currentUser.id,
    action: removed ? 'unpublish' : 'reject',
    closeReports: { trainingEvidence: options.trainingEvidence ?? 'staff_or_user' },
  })
  await recordCommunityPublicationChange(query, communityId, postId)
  await query.commit()

  const recordFeedback = removed
    ? recordPublicationUnpublishedFeedback
    : recordPublicationRejectedFeedback
  await recordFeedback({
    actorUserId: currentUser.id,
    communityId,
    postId,
    reason,
    trainingEvidence: options.trainingEvidence ?? 'staff_or_user',
  })
  await recordModeratorAction(currentUser.id, {
    actionType: removed ? 'remove' : 'reject',
    communityId,
    postId,
    reason: reason ?? null,
  })
  void enqueueRefreshTopHashtags()
}
