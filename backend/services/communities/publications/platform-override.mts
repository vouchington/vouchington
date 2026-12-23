import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'
import { recordModeratorAction } from '@services/moderator-actions'
import { assertPublicationModeratorAccess, getPublicationReview } from './access.mts'
import { requestCommunityModerationRun } from './moderation-run.mts'
import { recordCommunityPublicationChange } from './publication-change.mts'
import { recordPublicationReviewChange, type PublicationReviewAction } from './review-change.mts'
import { createApprovalConflictError, parseApprovalContentSha256 } from './approval-content.mts'

export type PlatformPublicationOverrideAction = Exclude<PublicationReviewAction, 'hold'>

export type PlatformPublicationOverride = {
  action: PlatformPublicationOverrideAction
  reasonCode: string
  privateNote?: string
  /** The `content_sha256` of the post version that was reviewed. Required to approve. */
  contentSha256?: string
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
  const approvedContentSha256 =
    override.action === 'approve' ? parseApprovalContentSha256(override.contentSha256) : null
  assert(await getPublicationReview(communityId, postId), 404, 'Community post review not found')

  await using query = await beginTransaction()
  const { rows } = await write<{ already_unpublished: boolean; removed_held: boolean }>(
    createPlatformOverrideUpdate(
      communityId,
      postId,
      currentUser.id,
      override,
      approvedContentSha256,
    ),
    { query },
  )
  if (!rows[0] && approvedContentSha256) {
    throw await createApprovalConflictError(query, postId, approvedContentSha256)
  }
  assert(
    rows[0],
    409,
    override.action === 'reject'
      ? 'Cannot reject a post that is published or has already been removed'
      : 'Community post review changed concurrently',
  )
  // Rejecting a held post removes it, because it was public.
  const applied = rows[0].removed_held ? 'unpublish' : override.action
  await recordPublicationReviewChange(query, {
    communityId,
    postId,
    actorUserId: currentUser.id,
    action: applied,
    platformOverride: true,
    alreadyUnpublished: rows[0].already_unpublished,
    reasonCode: override.reasonCode,
    privateNote: override.privateNote,
  })
  await recordCommunityPublicationChange(query, communityId, postId)
  if (override.action === 'approve' || override.action === 'restore') {
    await requestCommunityModerationRun(query, postId)
  }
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

function createPlatformOverrideUpdate(
  communityId: string,
  postId: string,
  actorUserId: string,
  override: PlatformPublicationOverride,
  approvedContentSha256: Buffer | null,
) {
  const action = override.action
  const isApprove = action === 'approve' || action === 'restore'
  const isReject = action === 'reject'
  // Rejecting a held post removes it instead: see rejectPublication. The WHERE below limits a
  // rejection to a post that is not approved and not removed, which includes a rejected one, so
  // the rejected_at IS NULL tests keep an already rejected post from being treated as a removal.
  // An approval or restore records the text it published, as approvePublication does, so that text
  // is not held, classified or paid for again. An approval also applies only to the text reviewed.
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
      AND (NOT ${isReject} OR (approved_at IS NULL AND unpublished_at IS NULL))
      AND (${approvedContentSha256}::bytea IS NULL OR EXISTS (
        SELECT 1 FROM posts post
        WHERE post.id = ${postId} AND post.deleted_at IS NULL
          AND post.llm_moderation_content_sha256 = ${approvedContentSha256}
      ))
    RETURNING OLD.unpublished_at IS NOT NULL AS already_unpublished,
      ${isReject} AND NEW.unpublished_at IS NOT NULL AS removed_held`
}

function assertReasonCode(reasonCode: string): void {
  assert(/^[a-z][a-z0-9_]{0,99}$/.test(reasonCode), 422, 'Reason code must be a stable identifier')
}
