import assert from 'http-assert'
import sql from 'sql-template-strings'
import { write, type QueryOptions } from '@data-stores/psql'
import type {
  ModerationTrainingEvidence,
  ModerationTrainingFeedback,
  RecordModerationTrainingFeedbackInput,
} from './types.mts'

export function recordModerationTrainingFeedback(
  input: RecordModerationTrainingFeedbackInput & { trainingEvidence: 'staff_or_user' },
  options?: QueryOptions,
): Promise<ModerationTrainingFeedback>
export function recordModerationTrainingFeedback(
  input: RecordModerationTrainingFeedbackInput,
  options?: QueryOptions,
): Promise<ModerationTrainingFeedback | null>
export async function recordModerationTrainingFeedback(
  input: RecordModerationTrainingFeedbackInput,
  options?: QueryOptions,
): Promise<ModerationTrainingFeedback | null> {
  if (input.trainingEvidence === 'agent') return null
  if (input.sourceType === 'moderation_report') {
    assert(input.moderationReportId != null, 422, 'moderationReportId is required')
  } else if (input.sourceType === 'moderation_appeal') {
    assert(input.moderationAppealId != null, 422, 'moderationAppealId is required')
  } else if (input.sourceType === 'review_dispute') {
    assert(input.reviewDisputeId != null, 422, 'reviewDisputeId is required')
  }
  assert(input.humanAction.trim() === input.humanAction, 422, 'humanAction must be trimmed')
  assert(
    input.humanAction.length > 0 && input.humanAction.length <= 120,
    422,
    'humanAction invalid',
  )
  assert(
    input.reasonCode == null ||
      (input.reasonCode.trim() === input.reasonCode && input.reasonCode.length <= 120),
    422,
    'reasonCode invalid',
  )
  const confidence = input.labelConfidence ?? 1
  const note = input.note == null ? null : input.note.slice(0, 2000)
  assert(confidence >= 0 && confidence <= 1, 422, 'labelConfidence invalid')

  const { rows } = await write(
    sql`/* recordModerationTrainingFeedback */
      INSERT INTO moderation_training_feedbacks (
        source_type,
        event_type,
        label,
        human_action,
        reason_code,
        note,
        label_confidence,
        actor_user_id,
        community_id,
        post_id,
        agent_moderation_id,
        moderation_report_id,
        moderation_appeal_id,
        review_dispute_id,
        post_clearance_change_id,
        input_sha256,
        metadata
      )
      VALUES (
        ${input.sourceType},
        ${input.eventType},
        ${input.label},
        ${input.humanAction},
        ${input.reasonCode ?? null},
        ${note},
        ${confidence},
        ${input.actorUserId ?? null},
        ${input.communityId ?? null},
        ${input.postId ?? null},
        ${input.agentModerationId ?? null},
        ${input.moderationReportId ?? null},
        ${input.moderationAppealId ?? null},
        ${input.reviewDisputeId ?? null},
        ${input.postClearanceChangeId ?? null},
        ${input.inputSha256 ?? null},
        ${JSON.stringify(input.metadata ?? {})}::jsonb
      )
      RETURNING id, source_type, event_type, label, human_action, reason_code, note, label_confidence,
        actor_user_id, community_id, post_id, agent_moderation_id, moderation_report_id, moderation_appeal_id,
        review_dispute_id, post_clearance_change_id, input_sha256, metadata, created_at, updated_at
    `,
    undefined,
    options,
  )

  return rows[0] as ModerationTrainingFeedback
}

/** Append to a report closure's WITH clause. Only its newly resolved rows supply evidence. */
export function actionedReportFeedbackCte(evidence: ModerationTrainingEvidence) {
  if (evidence === 'agent') return sql``
  return sql`
      , feedback AS (
        INSERT INTO moderation_training_feedbacks (
          source_type, event_type, label, human_action, actor_user_id, community_id,
          post_id, moderation_report_id, metadata
        )
        SELECT 'moderation_report', 'report_resolved', 'accepted', 'report_actioned',
          resolved_by_id, community_id, post_id, id,
          jsonb_build_object('entity_type', CASE WHEN post_type = 'comment' THEN 'comment' ELSE 'post' END,
            'entity_id', post_id, 'report_reason', reason)
        FROM resolved WHERE resolution_action = 'actioned'
      )`
}
