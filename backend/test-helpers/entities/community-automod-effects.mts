import { beginTransaction, read, write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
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
