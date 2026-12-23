import { beginTransaction, read, write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '../dynamic-config.mts'
import { waitForBlockedTestWriters } from '../postgres-lock-wait.mts'
import { deleteOldClassifierRuns } from '../../services/data-retention/cleanup-classifier-runs.mts'
import {
  recordAutomodActionFeedback,
  searchRecentAutomodActions,
} from '../../services/moderation-training/index.mts'
import { getAutomodFeedbackContext } from '../../services/moderation-training/automod-feedback-context.mts'
import { applyAutomodReinstate } from '../../services/moderation-training/automod-feedback-reinstate.mts'
import { parseAutomodActionSourceKey } from '../../services/moderation-training/recent-actions.mts'
import { moderatorEvalsConfig } from '../../services/evals/moderator-evals-config.mts'
import { holdPostForAutomodFlag } from '../../services/communities/publications/agent-moderate.mts'
import { getModerationSystemUserId } from '../../services/users/system-users.mts'

export async function readTestCommunityPostReviewHistory(postId: string) {
  const { rows } = await read<{
    action: string
    actor_user_id: string
    is_platform_override: boolean
  }>(
    sql`/* readTestCommunityPostReviewHistory */
    SELECT change_type AS action, changed_by_id AS actor_user_id, is_platform_override FROM community_post_review_changes
    WHERE post_id = ${postId} ORDER BY id`,
  )
  return rows
}

export async function countTestWithdrawalModeratorActions(
  postId: string,
  actionType: 'remove' | 'hold' = 'remove',
): Promise<number> {
  const { rows } = await read<{ count: number }>(sql`/* countTestWithdrawalModeratorActions */
    SELECT count(*)::integer AS count FROM moderator_actions
    WHERE post_id = ${postId} AND action_type = ${actionType}::moderator_action_types`)
  return rows[0]!.count
}

export async function activateTestCommunityAgentPromptHoursAgo(
  promptId: string,
  hoursAgo: number,
): Promise<void> {
  await write(sql`/* activateTestCommunityAgentPromptHoursAgo */
    UPDATE community_agent_prompts
    SET activated_at = now() - ${hoursAgo} * interval '1 hour'
    WHERE id = ${promptId}`)
}

/** Deactivates on the caller's transaction, so only that transaction sees the prompt gone. */
export async function deactivateTestCommunityAgentPromptInTransaction(
  query: TransactionQuery,
  promptId: string,
): Promise<void> {
  await query(sql`/* deactivateTestCommunityAgentPromptInTransaction */
    UPDATE community_agent_prompts
    SET is_slot_allocated = false, activated_at = NULL, deactivated_at = now()
    WHERE id = ${promptId}`)
}

/** The classifier's hold, committed on its own, as its completion transaction would. */
export async function holdTestCommunityPost(input: {
  communityId: string
  postId: string
  contentSha256: Buffer
  ruleId: string
}): Promise<boolean> {
  const moderationSystemUserId = await getModerationSystemUserId()
  await using query = await beginTransaction()
  const held = await holdPostForAutomodFlag(query, { ...input, moderationSystemUserId })
  await query.commit()
  return held
}

/**
 * Commits a hold only after `racingWrite` has queued behind it on the review row, so it passed its
 * own checks before the hold. Returns what it threw.
 */
export async function holdTestCommunityPostUnder(
  input: Parameters<typeof holdTestCommunityPost>[0],
  marker: string,
  racingWrite: () => Promise<unknown>,
): Promise<unknown> {
  const moderationSystemUserId = await getModerationSystemUserId()
  await using holder = await beginTransaction()
  await holdPostForAutomodFlag(holder, { ...input, moderationSystemUserId })
  const outcome = racingWrite().catch((err: unknown) => err)
  await waitForBlockedTestWriters(holder, marker, 1)
  await holder.commit()
  return await outcome
}

/**
 * Commits an approval only after `racingWrite` has queued behind it on the review row, so it passed
 * its own checks while the post was still waiting. Returns what it threw.
 */
export async function approveTestCommunityPostUnder(
  postId: string,
  marker: string,
  racingWrite: () => Promise<unknown>,
): Promise<unknown> {
  await using holder = await beginTransaction()
  await holder(sql`/* approveTestCommunityPostUnder */
    UPDATE community_post_reviews
    SET reviewed_at = CURRENT_TIMESTAMP, approved_at = CURRENT_TIMESTAMP
    WHERE post_id = ${postId}`)
  const outcome = racingWrite().catch((err: unknown) => err)
  await waitForBlockedTestWriters(holder, marker, 1)
  await holder.commit()
  return await outcome
}

/** Deletes the post's finished classifier runs through the retention cleanup, as age would. */
export async function retireTestPostClassifierRuns(postId: string): Promise<void> {
  await using query = await beginTransaction()
  const { rows } = await query<{ id: string }>(sql`/* retireTestPostClassifierRuns */
    SELECT id FROM classifier_runs WHERE post_id = ${postId}`)
  const deleted = await deleteOldClassifierRuns(
    query,
    rows.map(row => row.id),
  )
  if (deleted === 0 || deleted !== rows.length) throw new Error('classifier runs were not retired')
  await query.commit()
}

/** Reinstates the community's one rule-removed post through automod feedback. */
export async function reinstateTestRemovedPost(communityId: string, actorUserId: string) {
  const { actions } = await searchRecentAutomodActions(communityId, {
    sourceType: 'community_prompt',
    limit: 1,
  })
  return recordAutomodActionFeedback({
    communityId,
    actorUserId,
    sourceKey: actions[0]!.source_key,
    outcome: 'false_positive',
    action: 'reinstate',
  })
}

/**
 * Reads the community's one rule-removed post as automod feedback would, before anything else
 * changes it. `submit` sends the reinstate request; `applyAsRead` writes from that earlier read,
 * as a request racing a later change would.
 */
export async function readTestAutomodReinstate(communityId: string, actorUserId: string) {
  const { actions } = await searchRecentAutomodActions(communityId, {
    sourceType: 'community_prompt',
    limit: 1,
  })
  const input = {
    communityId,
    actorUserId,
    sourceKey: actions[0]!.source_key,
    outcome: 'false_positive',
    action: 'reinstate',
  } as const
  const parsed = parseAutomodActionSourceKey(input.sourceKey)!
  let context: Awaited<ReturnType<typeof getAutomodFeedbackContext>>
  {
    await using query = await beginTransaction()
    const { sourceType, id, inputSha256 } = parsed
    context = await getAutomodFeedbackContext(communityId, sourceType, id, inputSha256, { query })
  }
  return {
    submit: () => recordAutomodActionFeedback(input),
    applyAsRead: async () => {
      await using query = await beginTransaction()
      const applied = await applyAutomodReinstate(query, input, context!, parsed)
      await query.commit()
      return applied
    },
  }
}

/** Turns slot gating on, so a community with no classifier slot has its classifier switched off. */
export async function turnOffTestCommunityClassifiers() {
  await moderatorEvalsConfig.waitForInitialization()
  onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
}

/** The community's recent automod actions, as its moderators list them. */
export async function readTestRecentAutomodActions(communityId: string) {
  return (await searchRecentAutomodActions(communityId)).actions
}

/** A moderator's reinstate of one recent action, as automod feedback submits it. */
export function submitTestAutomodReinstate(
  communityId: string,
  actorUserId: string,
  sourceKey: string,
) {
  return recordAutomodActionFeedback({
    communityId,
    actorUserId,
    sourceKey,
    outcome: 'false_positive',
    action: 'reinstate',
  })
}
