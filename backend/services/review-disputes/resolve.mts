import { rejectUnresolvableDispute } from './assert-delivered.mts'
import {
  registerPostCommitAction,
  runWithTransaction,
  type TransactionQuery,
} from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import onError from '@modules/on-error'
import { setPostClearanceStatus } from '@services/post-clearance'
import {
  recordModerationTrainingFeedback,
  type ModerationTrainingEvidence,
} from '@services/moderation-training'
import type { ReviewDisputeResponse } from './types.mts'
import type { PrivateUser } from '@services/users/types'
import { getReviewDisputeAfterMutation } from './get.mts'
import { appendLifecycleChange } from './lifecycle.mts'
import { logDisputeResolution } from './resolution-modlog.mts'
import { DISPUTE_RETURNING, type ReviewDisputeResolutionRow } from './resolve-shared.mts'
export { dismissPendingDisputesForDeletedReview } from './dismiss-deleted.mts'
export { dismissReviewDispute } from './dismiss-dispute.mts'

export async function resolveReviewDisputeRemove(
  staffUserId: string,
  disputeId: string,
  trainingEvidence: ModerationTrainingEvidence,
  viewer?: PrivateUser | null,
): Promise<ReviewDisputeResponse> {
  const now = new Date()
  return runWithTransaction(undefined, async (query: TransactionQuery) => {
    const { rows } = await query<ReviewDisputeResolutionRow>(
      sql`/* resolveReviewDisputeRemove */
      UPDATE review_disputes
      SET resolution_action = 'remove',
          resolved_at = ${now},
          resolved_by_id = ${staffUserId}
      WHERE id = ${disputeId} AND sent_at IS NOT NULL AND resolved_at IS NULL
      RETURNING `.append(DISPUTE_RETURNING),
    )
    const row = rows[0]
    if (!row) return rejectUnresolvableDispute(disputeId, { query })

    // Marked as a staff decision so community automod feedback cannot reinstate the review. A
    // deleted review takes no mark, because a platform override throws for it
    // (ensureCurrentPostModerationVersion excludes deleted posts), and it cannot be reinstated.
    // ast-grep-ignore: no-three-sequential-awaits -- clearance, audit and training feedback share this transaction.
    await setPostClearanceStatus(
      row.post_id,
      'rejected',
      staffUserId,
      { query },
      {},
      row.post_is_live ? { reasonCode: 'review_dispute_upheld', platformOverride: true } : {},
    )
    await appendLifecycleChange(disputeId, 'resolve_remove', staffUserId, {}, { query })
    await recordModerationTrainingFeedback(
      {
        trainingEvidence,
        sourceType: 'review_dispute',
        eventType: 'dispute_resolved',
        label: 'accepted',
        humanAction: 'resolve_remove',
        actorUserId: staffUserId,
        communityId: row.community_id,
        postId: row.post_id,
        reviewDisputeId: disputeId,
        metadata: { reason: row.reason, recommended_action: row.recommended_action },
      },
      { query },
    )
    if (row.post_author_id) {
      const { createPostRemovedNotification } =
        await import('@services/notifications/create-post-removed-notification')
      await createPostRemovedNotification(row.post_author_id, row.post_id, { query, disputeId })
    }
    await logDisputeResolution(staffUserId, 'resolve_report', disputeId, row.post_id, { query })
    return getReviewDisputeAfterMutation(disputeId, { query, viewer })
  })
}

export async function resolveReviewDisputeAnnotate(
  staffUserId: string,
  disputeId: string,
  bodyText: string,
  trainingEvidence: ModerationTrainingEvidence,
  viewer?: PrivateUser | null,
): Promise<ReviewDisputeResponse> {
  assert(bodyText.trim().length > 0, 422, 'body_text is required for annotation')
  assert(bodyText.length <= 2000, 422, 'body_text too long')
  const trimmedBody = bodyText.trim()
  const now = new Date()

  return runWithTransaction(undefined, async (query: TransactionQuery) => {
    const { rows: disputeRows } = await query<ReviewDisputeResolutionRow>(
      sql`/* resolveReviewDisputeAnnotate:resolve */
      UPDATE review_disputes
      SET resolution_action = 'annotate',
          resolved_at = ${now},
          resolved_by_id = ${staffUserId}
      WHERE id = ${disputeId} AND sent_at IS NOT NULL AND resolved_at IS NULL
      RETURNING `.append(DISPUTE_RETURNING),
    )
    const row = disputeRows[0]
    if (!row) return rejectUnresolvableDispute(disputeId, { query })

    // ast-grep-ignore: no-three-sequential-awaits -- audit, annotation and training feedback share this transaction.
    await appendLifecycleChange(disputeId, 'resolve_annotate', staffUserId, {}, { query })
    await query(sql`/* resolveReviewDisputeAnnotate:annotation */
      INSERT INTO post_dispute_annotations (post_id, review_dispute_id, body_text, created_by_id)
      VALUES (${row.post_id}, ${disputeId}, ${trimmedBody}, ${staffUserId})
      ON CONFLICT DO NOTHING
    `)
    await recordModerationTrainingFeedback(
      {
        trainingEvidence,
        sourceType: 'review_dispute',
        eventType: 'dispute_resolved',
        label: 'edited',
        humanAction: 'resolve_annotate',
        actorUserId: staffUserId,
        communityId: row.community_id,
        postId: row.post_id,
        reviewDisputeId: disputeId,
        note: trimmedBody,
        metadata: { reason: row.reason, recommended_action: row.recommended_action },
      },
      { query },
    )
    if (row.post_author_id) {
      registerPostCommitAction(query, async () => {
        await import('@services/notifications/create-review-actioned-notification')
          .then(({ createReviewActionedNotification }) =>
            createReviewActionedNotification(row.post_author_id!, disputeId, row.post_id),
          )
          .catch(onError)
      })
    }
    await logDisputeResolution(staffUserId, 'resolve_report', disputeId, row.post_id, { query })
    return getReviewDisputeAfterMutation(disputeId, { query, viewer })
  })
}
