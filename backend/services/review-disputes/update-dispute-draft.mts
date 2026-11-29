import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { ReviewDisputeResponse } from './types.mts'
import { getReviewDisputeAfterMutation } from './get.mts'

export interface UpdateDisputeDraftInput {
  publicResponse?: string
  internalNotes?: string
}

export async function updateReviewDisputeDraft(
  staffUserId: string,
  disputeId: string,
  input: UpdateDisputeDraftInput,
): Promise<ReviewDisputeResponse> {
  assert(
    input.publicResponse !== undefined || input.internalNotes !== undefined,
    422,
    'At least one of public_response or internal_notes is required',
  )
  const now = new Date()
  const { rows } = await write(sql`/* updateReviewDisputeDraft */
    WITH previous AS MATERIALIZED (
      SELECT id, public_response, internal_notes FROM review_disputes
      WHERE id = ${disputeId} AND sent_at IS NULL AND resolved_at IS NULL
      FOR UPDATE
    ),
    updated AS (
      UPDATE review_disputes
      SET public_response = COALESCE(${input.publicResponse ?? null}, public_response),
          internal_notes = COALESCE(${input.internalNotes ?? null}, internal_notes),
          edited_at = ${now},
          edited_by_id = ${staffUserId},
          approved_at = NULL,
          approved_by_id = NULL
      WHERE id = (SELECT id FROM previous)
        AND sent_at IS NULL
        AND resolved_at IS NULL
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
        'edit',
        ${staffUserId},
        jsonb_build_object(
          'before', jsonb_build_object('public_response', previous.public_response, 'internal_notes', previous.internal_notes),
          'after', jsonb_build_object('public_response', COALESCE(${input.publicResponse ?? null}, previous.public_response), 'internal_notes', COALESCE(${input.internalNotes ?? null}, previous.internal_notes))
        )
      FROM updated
      JOIN previous ON previous.id = updated.id
    )
    SELECT id FROM updated
  `)
  const result = rows[0] as { id: string } | undefined
  assert(result, 404, 'Dispute not found or already sent')
  return getReviewDisputeAfterMutation(disputeId)
}
