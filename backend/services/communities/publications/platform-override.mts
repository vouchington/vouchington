import type { ModerationTrainingEvidence } from '@services/moderation-training/types'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { createCodedError } from '@vouchington/sentry'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { CONFLICT } from '@modules/on-error/error-codes'
import type { PrivateUser } from '@services/users/types'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'
import { recordModeratorAction } from '@services/moderator-actions'
import { assertPublicationModeratorAccess, getPublicationReview } from './access.mts'
import { recordCommunityPublicationChange } from './publication-change.mts'
import { recordPublicationReviewChange, type PublicationReviewAction } from './review-change.mts'
import { createReviewConflictError, parseReviewVersion } from './approval-content.mts'
import { moderatorReviewVersionSql } from './get.mts'

export type PlatformPublicationOverrideAction = Exclude<PublicationReviewAction, 'hold'>

export type PlatformPublicationOverride = {
  action: PlatformPublicationOverrideAction
  trainingEvidence?: ModerationTrainingEvidence
  reasonCode: string
  privateNote?: string
  /** The `review_version` of the post that was reviewed. Required to approve. */
  reviewVersion?: string
}

export async function overridePublication(
  currentUser: PrivateUser,
  communityId: string,
  postId: string,
  input: PlatformPublicationOverride,
): Promise<void> {
  const access = await assertPublicationModeratorAccess(currentUser, communityId)
  assert(access.isPlatformModerator, 403, 'Forbidden')
  const override = { ...input, privateNote: input.privateNote?.trim() || undefined }
  assertReasonCode(override.reasonCode)
  if (override.privateNote)
    assert(override.privateNote.length <= 4000, 422, 'Private note must be at most 4000 characters')
  const approvedVersion =
    override.action === 'approve' ? parseReviewVersion(override.reviewVersion, 'approve') : null
  assert(await getPublicationReview(communityId, postId), 404, 'Community post review not found')

  await using query = await beginTransaction()
  const applied = await applyPublicationOverride(
    query,
    currentUser.id,
    communityId,
    postId,
    override,
    approvedVersion,
  )
  await query.commit()

  const actionType =
    applied === 'reject' ? 'reject' : applied === 'unpublish' ? 'remove' : 'approve'
  await recordModeratorAction(currentUser.id, {
    actionType,
    communityId,
    postId,
    reason: override.reasonCode,
  })
  void enqueueRefreshTopHashtags()
}

export async function applyPublicationOverride(
  query: TransactionQuery,
  actorId: string,
  communityId: string,
  postId: string,
  override: PlatformPublicationOverride,
  approvedVersion: string | null,
  delegated = false,
) {
  const { rows } = await write<{ already_unpublished: boolean; removed_held: boolean }>(
    createPlatformOverrideUpdate(
      communityId,
      postId,
      actorId,
      override,
      approvedVersion,
      delegated,
    ),
    { query },
  )
  assert(!delegated || rows[0], 401, 'Delegated post removal was not applied')
  if (!rows[0] && approvedVersion) {
    throw await createReviewConflictError(query, postId, approvedVersion, 'approve')
  }
  assert(
    rows[0] || override.action !== 'reject',
    409,
    'Cannot reject a post that is published or has already been removed',
  )
  if (!rows[0]) throw createCodedError(409, 'Community post review changed concurrently', CONFLICT)
  // Rejecting a held post removes it, because it was public.
  const applied = rows[0].removed_held ? 'unpublish' : override.action
  await recordPublicationReviewChange(query, {
    communityId,
    postId,
    actorUserId: actorId,
    action: applied,
    closeReports: { trainingEvidence: override.trainingEvidence ?? 'staff_or_user' },
    platformOverride: true,
    alreadyUnpublished: rows[0].already_unpublished,
    reasonCode: override.reasonCode,
    privateNote: override.privateNote,
  })
  await recordCommunityPublicationChange(query, communityId, postId)
  return applied
}
function createPlatformOverrideUpdate(
  communityId: string,
  postId: string,
  actorUserId: string,
  override: PlatformPublicationOverride,
  approvedVersion: string | null,
  delegated = false,
) {
  const action = override.action
  const isApprove = action === 'approve' || action === 'restore'
  const isReject = action === 'reject'
  // Rejecting a held post removes it instead: see rejectPublication. The WHERE below limits a
  // rejection to a post that is not approved and not removed, which includes a rejected one, so
  // the rejected_at IS NULL tests keep an already rejected post from being treated as a removal.
  // An approval or restore records the text it published, as approvePublication does, so that text
  // is not classified again and no automod rule holds or removes the post. An approval
  // applies only to a post still waiting for a decision, in the version reviewed. A decided post is
  // reversed with restore.
  return sql`/* overridePublication */
    UPDATE community_post_reviews
    SET reviewed_at = CURRENT_TIMESTAMP,
        reviewed_by_id = ${actorUserId},
        approved_at = CASE
          WHEN ${isApprove} OR (${isReject} AND rejected_at IS NULL AND automod_action = 'hold')
            THEN CURRENT_TIMESTAMP
          WHEN ${isReject} THEN NULL ELSE approved_at END,
        rejected_at = CASE
          WHEN ${isReject} AND rejected_at IS NULL AND automod_action = 'hold' THEN NULL
          WHEN ${isReject} THEN CURRENT_TIMESTAMP
          WHEN ${isApprove} THEN NULL ELSE rejected_at END,
        reviewed_content_sha256 = CASE WHEN ${isApprove}
          THEN (SELECT llm_moderation_content_sha256 FROM posts WHERE id = ${postId})
          ELSE reviewed_content_sha256 END,
        rejection_reason = CASE WHEN ${isReject} THEN ${override.reasonCode} ELSE NULL END,
        unpublished_at = CASE
          WHEN ${action === 'unpublish'}
            OR (${isReject} AND rejected_at IS NULL AND automod_action = 'hold')
            THEN CURRENT_TIMESTAMP
          WHEN ${isApprove || isReject} THEN NULL ELSE unpublished_at END,
        unpublished_by_id = CASE
          WHEN ${action === 'unpublish'}
            OR (${isReject} AND rejected_at IS NULL AND automod_action = 'hold')
            THEN ${actorUserId}::uuid
          WHEN ${isApprove || isReject} THEN NULL ELSE unpublished_by_id END,
        platform_override_at = CURRENT_TIMESTAMP,
        platform_override_by_id = ${actorUserId},
        platform_override_action = CASE
          WHEN ${isReject} AND rejected_at IS NULL AND automod_action = 'hold'
            THEN 'unpublish'::community_post_review_platform_override_actions
          ELSE ${action}::community_post_review_platform_override_actions END,
        platform_override_reason_code = ${override.reasonCode},
        platform_override_private_note = ${override.privateNote ?? null}
    WHERE community_id = ${communityId}
      AND post_id = ${postId}
      AND (NOT ${delegated} OR EXISTS (
        SELECT 1 FROM users actor
        WHERE actor.id = ${actorUserId} AND actor.deleted_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM user_suspensions suspension
            WHERE suspension.user_id = actor.id AND suspension.lifted_at IS NULL
          )
      ))
      AND (NOT ${isReject} OR (approved_at IS NULL AND unpublished_at IS NULL))
      AND (NOT ${action === 'approve'}
        OR (approved_at IS NULL AND rejected_at IS NULL AND unpublished_at IS NULL))
      AND (${approvedVersion}::text IS NULL OR EXISTS (
        SELECT 1 FROM posts post
        WHERE post.id = ${postId} AND post.deleted_at IS NULL
          AND `.append(moderatorReviewVersionSql('post', 'community_post_reviews'))
    .append(sql` = ${approvedVersion}
      ))
    RETURNING OLD.unpublished_at IS NOT NULL AS already_unpublished,
      ${isReject} AND NEW.unpublished_at IS NOT NULL AS removed_held`)
}

function assertReasonCode(reasonCode: string): void {
  assert(/^[a-z][a-z0-9_]{0,99}$/.test(reasonCode), 422, 'Reason code must be a stable identifier')
}
