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
import { assertPublicationModeratorAccess, getPublicationReview } from './access.mts'
import { assertNotBanned } from '../bans/get.mts'
import { overridePublication } from './platform-override.mts'
import { requestCommunityModerationRun } from './moderation-run.mts'
import { recordPublicationReviewChange } from './review-change.mts'

export { assertModeratorAccess } from './access.mts'
export { unpublishPost } from './unpublish.mts'

export { overridePublication } from './platform-override.mts'

export async function approvePublication(
  currentUser: PrivateUser,
  communityId: string,
  postId: string,
  evidenceOptions: PublicationTrainingOptions = {},
): Promise<void> {
  const access = await assertPublicationModeratorAccess(currentUser, communityId)
  if (access.isPlatformModerator) {
    await overridePublication(currentUser, communityId, postId, {
      action: 'approve',
      reasonCode: 'staff_approved',
    })
    return
  }

  const publication = await assertCommunityPublicationCanChange(communityId, postId)
  assert(
    !publication.approved_at && !publication.rejected_at,
    422,
    'Community post review has already been reviewed',
  )
  assert(!publication.unpublished_at, 422, 'Community post has been unpublished')

  await using query = await beginTransaction()
  const options = { query }
  if (publication.submitted_by_id) {
    await assertNotBanned(communityId, publication.submitted_by_id, options)
  }
  const { rowCount } = await write(
    sql`/* approvePublication */
      UPDATE community_post_reviews
      SET reviewed_at = CURRENT_TIMESTAMP,
          reviewed_by_id = ${currentUser.id},
          approved_at = CURRENT_TIMESTAMP,
          reviewed_content_sha256 = (
            SELECT llm_moderation_content_sha256 FROM posts WHERE id = ${postId}
          )
      WHERE community_id = ${communityId}
        AND post_id = ${postId}
        AND approved_at IS NULL
        AND rejected_at IS NULL
        AND platform_override_at IS NULL`,
    options,
  )
  const changed = (rowCount ?? 0) > 0
  if (changed) {
    await Promise.all([
      recordPublicationReviewChange(query, {
        communityId,
        postId,
        actorUserId: currentUser.id,
        action: 'approve',
      }),
      recordCommunityPublicationChange(query, communityId, postId),
    ])
    await requestCommunityModerationRun(query, postId)
  }
  await query.commit()

  if (changed) {
    await recordPublicationApprovedFeedback({
      actorUserId: currentUser.id,
      communityId,
      postId,
      communityTrusted: Boolean(access.community.trusted_at),
      trainingEvidence: evidenceOptions.trainingEvidence ?? 'staff_or_user',
    })
    await recordModeratorAction(currentUser.id, { actionType: 'approve', communityId, postId })
    void enqueueRefreshTopHashtags()
  }
}

export async function rejectPublication(
  currentUser: PrivateUser,
  communityId: string,
  postId: string,
  rawReason?: string,
  evidenceOptions: PublicationTrainingOptions = {},
): Promise<void> {
  const reason = rawReason?.trim() || undefined
  const access = await assertPublicationModeratorAccess(currentUser, communityId)
  if (access.isPlatformModerator) {
    await overridePublication(currentUser, communityId, postId, {
      action: 'reject',
      reasonCode: 'staff_rejected',
      privateNote: reason,
    })
    return
  }
  if (reason) assert(reason.length <= 1000, 422, 'Reason must be at most 1000 characters')

  const publication = await assertCommunityPublicationCanChange(communityId, postId)
  assert(
    !publication.approved_at && !publication.rejected_at,
    422,
    'Community post review has already been reviewed',
  )

  await using query = await beginTransaction()
  // A held post was public, so rejecting it is a removal: the row is written as published and then
  // removed by this moderator, which gives the author the removal notice and appeal.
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
        AND platform_override_at IS NULL
      RETURNING rejected_at IS NULL AS removed`,
    { query },
  )
  const changed = rows[0] !== undefined
  const removed = rows[0]?.removed ?? false
  if (changed) {
    await recordPublicationReviewChange(query, {
      communityId,
      postId,
      actorUserId: currentUser.id,
      action: removed ? 'unpublish' : 'reject',
    })
    await recordCommunityPublicationChange(query, communityId, postId)
  }
  await query.commit()

  if (changed) {
    const recordFeedback = removed
      ? recordPublicationUnpublishedFeedback
      : recordPublicationRejectedFeedback
    await recordFeedback({
      actorUserId: currentUser.id,
      communityId,
      postId,
      reason,
      trainingEvidence: evidenceOptions.trainingEvidence ?? 'staff_or_user',
    })
    await recordModeratorAction(currentUser.id, {
      actionType: removed ? 'remove' : 'reject',
      communityId,
      postId,
      reason: reason ?? null,
    })
    void enqueueRefreshTopHashtags()
  }
}

async function assertCommunityPublicationCanChange(communityId: string, postId: string) {
  const publication = await getPublicationReview(communityId, postId)
  assert(publication, 404, 'Community post review not found')
  assert(
    !publication.platform_override_at,
    403,
    'This publication has a platform moderation override',
  )
  return publication
}
