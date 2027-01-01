import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { createReviewDisputeResolvedNotification } from '@services/notifications/create-review-dispute-resolved-notification'
import type { ReviewDisputeResponse } from './types.mts'
import type { PrivateUser } from '@services/users/types'
import { getReviewDisputeAfterMutation, getReviewDisputeByIdFromPrimary } from './get.mts'

export async function sendApprovedReviewDisputeResolution(
  staffUserId: string,
  disputeId: string,
  viewer?: PrivateUser | null,
): Promise<ReviewDisputeResponse> {
  const now = new Date()
  const { rows } = await write<{
    id: string
    disputant_user_id: string
  }>(sql`/* sendApprovedReviewDisputeResolution */
    WITH updated AS (
      UPDATE review_disputes
      SET lifecycle_revision_token = uuidv7(),
          sent_at = ${now}
      WHERE id = ${disputeId}
        AND approved_at IS NOT NULL
        AND sent_at IS NULL
        AND public_response IS NOT NULL
        AND public_response <> ''
      RETURNING id, lifecycle_revision_token, disputant_user_id
    ),
    inserted_change AS (
      INSERT INTO review_dispute_lifecycle_changes (
        id, review_dispute_id,
        change_type,
        changed_by_id,
        metadata
      )
      SELECT
        updated.lifecycle_revision_token, updated.id,
        'send',
        ${staffUserId},
        '{}'::jsonb
      FROM updated
    )
    SELECT id, disputant_user_id FROM updated
  `)
  const result = rows[0]
  if (!result) return rejectUnsendableDispute(disputeId)

  // Deliver the human-approved response to the disputant. Awaited so a delivery
  // failure surfaces to the caller instead of being silently swallowed.
  await createReviewDisputeResolvedNotification(result.disputant_user_id, disputeId)

  return getReviewDisputeAfterMutation(disputeId, { viewer })
}

/**
 * Explains a send update that matched no row. The update's predicates guard the success path, so
 * only a miss reads, and it reports the same precedence a pre-read of the dispute would.
 */
async function rejectUnsendableDispute(disputeId: string): Promise<never> {
  const dispute = await getReviewDisputeByIdFromPrimary(disputeId)
  assert(dispute, 404, 'Dispute not found')
  // Legally required invariant: approved_at MUST be set before sending
  assert(dispute.approved_at != null, 422, 'Dispute must be approved before sending')
  assert(dispute.sent_at == null, 422, 'Dispute resolution has already been sent')
  assert(dispute.public_response, 422, 'Dispute has no public response to send')
  // A concurrent send won between the update and this read.
  assert(false, 422, 'Dispute resolution has already been sent')
}
