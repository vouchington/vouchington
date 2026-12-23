import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { ReviewDisputeResponse } from './types.mts'
import type { PrivateUser } from '@services/users/types'
import { getReviewDisputeAfterMutation } from './get.mts'

export async function approveReviewDispute(
  staffUserId: string,
  disputeId: string,
  viewer?: PrivateUser | null,
): Promise<ReviewDisputeResponse> {
  const now = new Date()
  const { rows } = await write(sql`/* approveReviewDispute */
    WITH updated AS (
      UPDATE review_disputes
      SET approved_at = ${now},
          approved_by_id = ${staffUserId}
      WHERE id = ${disputeId}
        AND sent_at IS NULL
        AND resolved_at IS NULL
        AND public_response IS NOT NULL
      RETURNING id
    ),
    inserted_change AS (
      INSERT INTO review_dispute_lifecycle_changes (
        review_dispute_id,
        change_type,
        changed_by_id,
        metadata
      )
      SELECT
        updated.id,
        'approve',
        ${staffUserId},
        '{}'::jsonb
      FROM updated
    )
    SELECT id FROM updated
  `)
  const result = rows[0] as { id: string } | undefined
  assert(result, 404, 'Dispute not found, already sent, or has no public response to approve')
  return getReviewDisputeAfterMutation(disputeId, { viewer })
}
