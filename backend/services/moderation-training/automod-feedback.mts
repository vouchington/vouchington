import assert from 'http-assert'
import { beginTransaction } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import {
  getAutomodFeedbackContext,
  hasExistingAutomodFeedback,
  lockAutomodFeedbackPostRow,
} from './automod-feedback-context.mts'
import { recordModerationTrainingFeedback } from './feedback.mts'
import { parseAutomodActionSourceKey } from './recent-actions.mts'
import { applyAutomodReinstate } from './automod-feedback-reinstate.mts'
import { applyAutomodKeepRemoved } from './automod-feedback-keep-removed.mts'
import type { RecordAutomodActionFeedbackInput } from './automod-feedback-input.mts'

export async function recordAutomodActionFeedback(input: RecordAutomodActionFeedbackInput) {
  const parsed = parseAutomodActionSourceKey(input.sourceKey)
  assert(parsed, 422, 'Invalid source key')
  assert(
    input.action !== 'reinstate' || input.outcome === 'false_positive',
    422,
    'Only false positives can be reinstated',
  )
  assert(
    input.action !== 'keep_removed' || input.outcome === 'true_positive',
    422,
    'Only true positives can be kept removed',
  )
  await using query = await beginTransaction()
  let context = await getAutomodFeedbackContext(
    input.communityId,
    parsed.sourceType,
    parsed.id,
    parsed.inputSha256,
    { query },
  )
  assert(context, 404, 'Automod action not found')
  assert(
    await lockAutomodFeedbackPostRow(context.post_id, query),
    409,
    'Automod action state changed',
  )
  context = await getAutomodFeedbackContext(
    input.communityId,
    parsed.sourceType,
    parsed.id,
    parsed.inputSha256,
    { query },
  )
  assert(context, 409, 'Automod action state changed')
  assert(
    !context.is_label_only || input.action === 'label_only',
    422,
    'A held or approved post takes a label only',
  )
  assert(
    !(await hasExistingAutomodFeedback({
      sourceType: parsed.sourceType,
      postId: context.post_id,
      agentModerationId: context.agent_moderation_id,
      inputSha256: context.input_sha256,
      query,
    })),
    409,
    'Automod action already reviewed',
  )
  const postIdToInvalidate = context.post_id

  const trainingFeedback = await recordModerationTrainingFeedback(
    {
      trainingEvidence: 'staff_or_user',
      sourceType: parsed.sourceType,
      eventType: 'automod_reviewed',
      label: getAutomodFeedbackLabel(input.outcome, context.is_approval === true),
      humanAction: input.action,
      reasonCode: input.reasonCode ?? null,
      note: input.note ?? null,
      labelConfidence: 1,
      actorUserId: input.actorUserId,
      communityId: input.communityId,
      postId: context.post_id,
      agentModerationId: context.agent_moderation_id,
      inputSha256: context.input_sha256,
      metadata: {
        source_key: input.sourceKey,
        outcome: input.outcome,
        source_type: parsed.sourceType,
      },
    },
    { query },
  )

  let appliedAction = true
  let returnedToQueue = false
  if (input.action === 'reinstate') {
    const reinstatement = await applyAutomodReinstate(query, input, context, parsed)
    appliedAction = reinstatement.applied
    returnedToQueue = reinstatement.returnedToQueue
  } else if (input.action === 'keep_removed' && parsed.sourceType !== 'community_prompt') {
    appliedAction = await applyAutomodKeepRemoved(query, input, context, parsed)
  }

  const feedback = Object.assign(trainingFeedback, {
    applied_action: appliedAction,
    returned_to_queue: returnedToQueue,
  })
  await query.commit()
  if (postIdToInvalidate) await invalidate.posts(postIdToInvalidate)
  return feedback
}

/** `outcome` says whether the action was wrong; the stored label says what that makes the post. */
function getAutomodFeedbackLabel(
  outcome: RecordAutomodActionFeedbackInput['outcome'],
  isApproval: boolean,
) {
  const wrong = outcome === 'false_positive'
  if (isApproval) return wrong ? 'false_negative_candidate' : 'true_negative'
  return wrong ? 'false_positive' : 'true_positive'
}
