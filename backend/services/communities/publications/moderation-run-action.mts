import type { TransactionQuery } from '@data-stores/psql'
import type { CommunityAutomodAction } from '@voucha/types'
import sql from 'sql-template-strings'
import { holdPostForAutomodFlag, unpublishPostForAutomodFlag } from './agent-moderate.mts'
import { approvePostForAutomodRule } from './automod-approve.mts'

/** The action applied to the post, or null if none was. */
export type AppliedCommunityAutomodAction = Exclude<CommunityAutomodAction, 'record_only'> | null

/**
 * Applies the strongest active rule matched in the request's current traversal. The completion
 * transaction calls it for new work, and an edit back to already classified text calls it too,
 * with `allowApprove` off: stored matches only ever withdraw a post.
 */
export async function applyCommunityModerationAction(
  query: TransactionQuery,
  input: {
    requestId: string
    communityId: string
    postId: string
    inputSha256: Buffer
    actorId: string
    allowApprove: boolean
  },
): Promise<AppliedCommunityAutomodAction> {
  const winner = await readCommunityAutomodAction(query, input.communityId, input.requestId)
  if (!winner?.is_current_wording) return null
  const action = winner.automod_action
  const target = {
    ruleId: winner.id,
    communityId: input.communityId,
    postId: input.postId,
    contentSha256: input.inputSha256,
    moderationSystemUserId: input.actorId,
  }
  if (action === 'hold') {
    return (await holdPostForAutomodFlag(query, target)) ? 'hold' : null
  }
  if (action === 'unpublish') {
    const removal = await unpublishPostForAutomodFlag(query, {
      ...target,
      reviewVersion: winner.input_review_version,
    })
    return removal === 'removed' ? 'unpublish' : null
  }
  // A stronger rule matched under wording it no longer has: nothing weaker may publish the post.
  if (
    action !== 'approve' ||
    !input.allowApprove ||
    winner.has_stale_withdrawal ||
    winner.input_review_version === null
  ) {
    return null
  }
  const approved = await approvePostForAutomodRule(query, {
    ...target,
    reviewVersion: winner.input_review_version,
    ruleTextSha256: winner.rule_text_sha256,
  })
  return approved ? 'approve' : null
}

type WinningRule = {
  id: string
  automod_action: CommunityAutomodAction
  rule_text_sha256: Buffer
  is_current_wording: boolean
  has_stale_withdrawal: boolean
  input_review_version: string | null
}

/** A match under the rule's current wording outranks any match under wording it no longer has. */
async function readCommunityAutomodAction(
  query: TransactionQuery,
  communityId: string,
  requestId: string,
): Promise<WinningRule | null> {
  const { rows } = await query<WinningRule>(sql`
    /* readCommunityAutomodAction */
    SELECT rule.id, rule.automod_action, matched.rule_text_sha256, request.input_review_version,
      matched.rule_text_sha256 = sha256(convert_to(prompt.prompt, 'UTF8')) AS is_current_wording,
      bool_or(
        matched.rule_text_sha256 <> sha256(convert_to(prompt.prompt, 'UTF8'))
        AND rule.automod_action IN ('hold', 'unpublish')
      ) OVER () AS has_stale_withdrawal
    FROM classifier_run_requests request
    JOIN classifier_run_request_matches matched ON matched.request_id = request.id
      AND matched.traversal = request.community_prompt_traversal
    JOIN community_agent_prompts rule ON rule.id = matched.community_agent_prompt_id
    JOIN agent_prompts prompt ON prompt.id = rule.id AND prompt.deleted_at IS NULL
    WHERE request.id = ${requestId} AND rule.community_id = ${communityId}
      AND rule.deleted_at IS NULL AND rule.is_slot_allocated AND rule.deactivated_at IS NULL
    ORDER BY is_current_wording DESC,
      CASE rule.automod_action
        WHEN 'unpublish' THEN 3 WHEN 'hold' THEN 2 WHEN 'approve' THEN 1 ELSE 0
      END DESC,
      rule.id ASC
    LIMIT 1
  `)
  return rows[0] ?? null
}
