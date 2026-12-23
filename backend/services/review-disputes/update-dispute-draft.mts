import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { ReviewDisputeResponse } from './types.mts'
import type { PrivateUser } from '@services/users/types'
import { getReviewDisputeAfterMutation } from './get.mts'

export interface UpdateDisputeDraftInput {
  publicResponse?: string
  internalNotes?: string
}

export async function updateReviewDisputeDraft(
  staffUserId: string,
  disputeId: string,
  input: UpdateDisputeDraftInput,
  viewer?: PrivateUser | null,
): Promise<ReviewDisputeResponse> {
  assert(
    input.publicResponse !== undefined || input.internalNotes !== undefined,
    422,
    'At least one of public_response or internal_notes is required',
  )
  const now = new Date()
  const { rows } = await write(sql`/* updateReviewDisputeDraft */
    WITH updated AS (
      UPDATE review_disputes
      SET public_response = COALESCE(${input.publicResponse ?? null}, public_response),
          internal_notes = COALESCE(${input.internalNotes ?? null}, internal_notes),
          edited_at = ${now},
          edited_by_id = ${staffUserId},
          approved_at = NULL,
          approved_by_id = NULL
      WHERE id = ${disputeId}
        AND sent_at IS NULL
        AND resolved_at IS NULL
      RETURNING id, old.public_response AS previous_response, old.internal_notes AS previous_notes,
        new.public_response, new.internal_notes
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
        'edit',
        ${staffUserId},
        jsonb_build_object(
          'before', jsonb_build_object('public_response', updated.previous_response, 'internal_notes', updated.previous_notes),
          'after', jsonb_build_object('public_response', updated.public_response, 'internal_notes', updated.internal_notes)
        )
      FROM updated
    )
    SELECT id FROM updated
  `)
  const result = rows[0] as { id: string } | undefined
  assert(result, 404, 'Dispute not found or already sent')
  return getReviewDisputeAfterMutation(disputeId, { viewer })
}
