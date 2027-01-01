import { rejectUnresolvableDispute } from './assert-delivered.mts'
import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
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

export async function dismissReviewDispute(
  staffUserId: string,
  disputeId: string,
  trainingEvidence: ModerationTrainingEvidence,
  viewer?: PrivateUser | null,
): Promise<ReviewDisputeResponse> {
  const now = new Date()
  return runWithTransaction(undefined, async (query: TransactionQuery) => {
    const { rows } = await query<ReviewDisputeResolutionRow>(
      sql`/* dismissReviewDispute */
      UPDATE review_disputes
      SET lifecycle_revision_token = uuidv7(),
          resolved_at = ${now},
          resolved_by_id = ${staffUserId},
          resolution_action = 'dismiss'
      WHERE id = ${disputeId} AND sent_at IS NOT NULL AND resolved_at IS NULL
      RETURNING `.append(DISPUTE_RETURNING),
    )
    const row = rows[0]
    if (!row) return rejectUnresolvableDispute(disputeId, { query })

    // ast-grep-ignore: no-three-sequential-awaits -- the audit, training feedback and moderation log share this transaction.
    await appendLifecycleChange(
      disputeId,
      row.lifecycle_revision_token,
      'dismiss',
      staffUserId,
      {},
      { query },
    )
    await recordModerationTrainingFeedback(
      {
        trainingEvidence,
        sourceType: 'review_dispute',
        eventType: 'dispute_resolved',
        label: 'rejected',
        humanAction: 'dismiss',
        actorUserId: staffUserId,
        communityId: row.community_id,
        postId: row.post_id,
        reviewDisputeId: disputeId,
        metadata: { reason: row.reason, recommended_action: row.recommended_action },
      },
      { query },
    )
    await logDisputeResolution(staffUserId, 'dismiss_report', disputeId, row.post_id, { query })
    return getReviewDisputeAfterMutation(disputeId, { query, viewer })
  })
}
