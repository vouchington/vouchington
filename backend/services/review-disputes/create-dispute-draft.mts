import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  aiDraftLifecycleMetadata,
  settleRunGatedAiDraft,
} from '@services/moderator-actions/ai-draft-save'
import type { ReviewDisputeRecommendedAction } from './config.mts'

export interface AiDraftInput {
  disputeId: string
  /** The admitted resolution run; only an active run may save a draft. */
  runId: string
  recommendedAction: ReviewDisputeRecommendedAction
  aiPublicResponse: string
  aiInternalResponse: string
  model: string
}

/**
 * Saves the draft and completes the run in one statement. The run row is locked because it is
 * written, so a delayed failure marker either lands first (nothing saves) or finds it complete.
 * Returns null when the run no longer applies (already finished, or the dispute left drafting).
 */
export async function createReviewDisputeDraft(
  input: AiDraftInput,
): Promise<{ id: string } | null> {
  const now = new Date()
  const { rows } = await write<{ id: string }>(sql`/* createReviewDisputeDraft */
    WITH updated AS (
      UPDATE review_disputes
      SET lifecycle_revision_token = uuidv7(),
          recommended_action = ${input.recommendedAction},
          ai_public_response = ${input.aiPublicResponse},
          ai_internal_response = ${input.aiInternalResponse},
          model = ${input.model},
          ai_drafted_at = ${now},
          ai_draft_run_id = ${input.runId}::uuid,
          public_response = ${input.aiPublicResponse},
          drafted_at = COALESCE(drafted_at, ${now})
      WHERE id = ${input.disputeId}
        AND approved_at IS NULL
        AND sent_at IS NULL
        AND resolved_at IS NULL
        AND EXISTS (
          SELECT 1 FROM review_dispute_resolution_runs run
          WHERE run.id = ${input.runId}::uuid AND run.review_dispute_id = review_disputes.id
            AND run.completed_at IS NULL AND run.failed_at IS NULL AND run.expired_at IS NULL
          -- lock-reason: prevents: saving a draft for a run that failed or expired during admission; writer: markReviewDisputeResolutionRunsFailed and markReviewDisputeResolutionRunsExpired
          FOR UPDATE
        )
      RETURNING id, lifecycle_revision_token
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
        'ai_draft',
        NULL,
        ${aiDraftLifecycleMetadata(input)}::jsonb
      FROM updated
    ),
    completed_run AS (
      UPDATE review_dispute_resolution_runs run
      SET completed_at = ${now},
          ai_drafted_at = ${now}
      FROM updated
      WHERE run.id = ${input.runId}::uuid
        AND run.review_dispute_id = updated.id
      RETURNING run.id
    )
    SELECT id FROM updated
  `)
  return settleRunGatedAiDraft(rows[0], () => findDisputeId(input.disputeId), 'Dispute not found')
}

async function findDisputeId(disputeId: string): Promise<string | undefined> {
  const { rows } = await write<{ id: string }>(sql`
    /* createReviewDisputeDraft:checkDispute */
    SELECT id FROM review_disputes WHERE id = ${disputeId}
  `)
  return rows[0]?.id
}
