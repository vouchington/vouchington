import type { TransactionQuery } from '@data-stores/psql'
import type { CommunityAutomodAction } from '@voucha/types'
import sql from 'sql-template-strings'
import { holdPostForAutomodFlag, unpublishPostForAutomodFlag } from './agent-moderate.mts'

/** The action applied to the post, or null if none was. */
export type AppliedCommunityAutomodAction = Exclude<CommunityAutomodAction, 'record_only'> | null

/**
 * Applies the strongest active rule matched in the request's current traversal. The completion
 * transaction calls it for new work, and an edit back to already classified text calls it too.
 */
export async function applyCommunityModerationAction(
  query: TransactionQuery,
  input: {
    requestId: string
    communityId: string
    postId: string
    inputSha256: Buffer
    actorId: string
  },
): Promise<AppliedCommunityAutomodAction> {
  const winner = await readCommunityAutomodAction(query, input.communityId, input.requestId)
  if (!winner) return null
  const action = winner.automod_action
  const target = {
    ruleId: winner.id,
    communityId: input.communityId,
    postId: input.postId,
    contentSha256: input.inputSha256,
  }
  if (action === 'hold') {
    const held = await holdPostForAutomodFlag(query, {
      ...target,
      moderationSystemUserId: input.actorId,
    })
    return held ? 'hold' : null
  }
  if (action === 'unpublish') {
    const removal = await unpublishPostForAutomodFlag(query, {
      ...target,
      moderationSystemUserId: input.actorId,
    })
    return removal === 'removed' ? 'unpublish' : null
  }
  return null
}

type WinningRule = { id: string; automod_action: CommunityAutomodAction }

async function readCommunityAutomodAction(
  query: TransactionQuery,
  communityId: string,
  requestId: string,
): Promise<WinningRule | null> {
  const { rows } = await query<WinningRule>(sql`
    /* readCommunityAutomodAction */
    SELECT rule.id, rule.automod_action
    FROM classifier_run_requests request
    JOIN classifier_run_request_matches matched ON matched.request_id = request.id
      AND matched.traversal = request.community_prompt_traversal
    JOIN community_agent_prompts rule ON rule.id = matched.community_agent_prompt_id
    WHERE request.id = ${requestId} AND rule.community_id = ${communityId}
      AND rule.deleted_at IS NULL AND rule.is_slot_allocated AND rule.deactivated_at IS NULL
    ORDER BY CASE automod_action WHEN 'unpublish' THEN 2 WHEN 'hold' THEN 1 ELSE 0 END DESC, rule.id ASC
    LIMIT 1
  `)
  return rows[0] ?? null
}
