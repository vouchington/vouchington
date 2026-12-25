import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { setPostClearanceStatus } from '@services/post-clearance'
import {
  recordModerationTrainingFeedback,
  type ModerationTrainingEvidence,
} from '@services/moderation-training'
import type { PrivateUser } from '@services/users/types'
import type { ModerationAppeal } from './config.mts'
import { appendAppealLifecycleChange } from './lifecycle.mts'
import { logAppealResolution } from './resolution-modlog.mts'
import { revokeUserWarning } from '@services/user-warnings'
import {
  APPEAL_RETURNING,
  finalizeDeliveredModerationAppeal,
  REDUCE_DELIVERED_APPEAL_RESOLUTION,
} from './resolve-shared.mts'
import { maybeResolveCase } from '@services/moderation-cases'
import { invalidate } from '@services/entity-cache/invalidate'
import { getModerationAppealAfterMutation } from './get.mts'
import { rejectUnresolvableAppeal } from './assert-delivered.mts'
import type { ModerationAppealResponse } from './types.mts'
import { liftCommunityBanById, liftUserSuspensionById } from './lift-sanctions.mts'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'
import { recordPostPublicationChange } from '@services/post-publication'

export { dismissModerationAppeal } from './dismiss-appeal.mts'

export async function resolveModerationAppealAccept(
  currentUser: { id: string; roles: readonly string[] },
  appealId: string,
  trainingEvidence: ModerationTrainingEvidence,
  viewer?: PrivateUser | null,
): Promise<ModerationAppealResponse> {
  const staffUserId = currentUser.id
  const now = new Date()
  let afterCommit: (() => Promise<void>) | undefined
  const response = await runWithTransaction(undefined, async (query: TransactionQuery) => {
    const { rows } = await query<ModerationAppeal>(
      sql`/* resolveModerationAppealAccept */
      UPDATE moderation_appeals
      SET resolution_action = 'accept',
          resolved_at = ${now},
          resolved_by_id = ${staffUserId}
      WHERE id = ${appealId} AND sent_at IS NOT NULL AND resolved_at IS NULL
      RETURNING `.append(APPEAL_RETURNING),
    )
    const row = rows[0]
    if (!row) return rejectUnresolvableAppeal(appealId, { query })

    // Undo the original action based on which FK is set
    if (row.user_warning_id) {
      await revokeUserWarning(staffUserId, row.user_warning_id, { query })
    } else if (row.community_ban_id) {
      await liftCommunityBanById(staffUserId, row.community_ban_id, { query })
    } else if (row.user_suspension_id) {
      assert(
        currentUser.roles.includes('administrator'),
        403,
        'Only administrators may accept suspension appeals',
      )
      await liftUserSuspensionById(staffUserId, row.user_suspension_id, { query })
    } else if (row.post_id) {
      if (row.post_removal_kind === 'community') {
        const { rows: reinstatedReviews } = await query<{ community_id: string }>(
          sql`/* resolveModerationAppealAccept:clearCommunityUnpublish */
  UPDATE community_post_reviews
  SET unpublished_at = NULL, unpublished_by_id = NULL, rejection_reason = NULL,
    queued_at = CASE WHEN approved_at IS NULL AND rejected_at IS NULL
      THEN CURRENT_TIMESTAMP ELSE queued_at END,
    reviewed_content_sha256 = (SELECT llm_moderation_content_sha256 FROM posts WHERE id = ${row.post_id})
  WHERE post_id = ${row.post_id} AND unpublished_at IS NOT NULL
  RETURNING community_id`,
        )
        const reinstatedReview = reinstatedReviews[0]
        if (reinstatedReview) {
          await recordPostPublicationChange(query, {
            scope: { type: 'post', postId: row.post_id },
            reason: 'community_publication_changed',
            impactedCommunityIds: [reinstatedReview.community_id],
            footprint: { priorCommunityId: reinstatedReview.community_id },
          })
        }
      } else {
        await setPostClearanceStatus(row.post_id, 'approved', staffUserId, { query })
      }
    }

    const lifecycleId = await appendAppealLifecycleChange(
      appealId,
      'resolve_accept',
      staffUserId,
      {},
      { query },
    )
    await Promise.all([
      query(sql`/* resolveModerationAppealAccept:setLifecycle */
        UPDATE moderation_appeals SET lifecycle_revision_token = ${lifecycleId} WHERE id = ${appealId}
      `),
      recordModerationTrainingFeedback(
        {
          trainingEvidence,
          sourceType: 'moderation_appeal',
          eventType: 'appeal_resolved',
          label: 'accepted',
          humanAction: 'resolve_accept',
          actorUserId: staffUserId,
          communityId: row.community_id,
          postId: row.post_id,
          moderationAppealId: appealId,
          metadata: { recommended_action: row.recommended_action },
        },
        { query },
      ),
    ])
    await logAppealResolution(
      staffUserId,
      'resolve_appeal',
      appealId,
      row.appellant_user_id,
      row.community_id,
      { query },
    )
    afterCommit = async () => {
      const postCommitWork: Promise<unknown>[] = [maybeResolveCase(row.case_id, staffUserId)]
      if (row.user_suspension_id) {
        postCommitWork.push(invalidate.users(row.appellant_user_id))
      }
      if (row.user_suspension_id || row.post_id) {
        void enqueueRefreshTopHashtags()
      }
      await Promise.all(postCommitWork)
    }
    return getModerationAppealAfterMutation(appealId, { query, viewer })
  })
  await afterCommit?.()
  return response
}

export async function resolveModerationAppealReduce(
  staffUserId: string,
  appealId: string,
  trainingEvidence: ModerationTrainingEvidence,
  viewer?: PrivateUser | null,
): Promise<ModerationAppealResponse> {
  return finalizeDeliveredModerationAppeal(
    staffUserId,
    appealId,
    REDUCE_DELIVERED_APPEAL_RESOLUTION,
    trainingEvidence,
    viewer,
  )
}
