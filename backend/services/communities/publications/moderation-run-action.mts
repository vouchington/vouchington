import type { TransactionQuery } from '@data-stores/psql'
import type { CommunityAutomodAction } from '@voucha/types'
import sql from 'sql-template-strings'
import { holdPostForAutomodFlag, unpublishPostForAutomodFlag } from './agent-moderate.mts'
import {
  approvePostForAutomodRule,
  removeWaitingPostForAutomodRule,
} from './automod-waiting-decisions.mts'
import { communityRuleMatchSha256 } from './rule-match-sha256.mts'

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
  if (!winner?.is_current_match) return null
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
    if ((await unpublishPostForAutomodFlag(query, target)) === 'removed') return 'unpublish'
    const reviewVersion = winner.input_review_version
    if (reviewVersion === null) return null
    const removed = await removeWaitingPostForAutomodRule(query, { ...target, reviewVersion })
    return removed ? 'unpublish' : null
  }
  if (action !== 'approve' || !input.allowApprove || winner.input_review_version === null) {
    return null
  }
  const approved = await approvePostForAutomodRule(query, {
    ...target,
    reviewVersion: winner.input_review_version,
    ruleMatchSha256: winner.rule_text_sha256,
  })
  return approved ? 'approve' : null
}

type WinningRule = {
  id: string
  automod_action: CommunityAutomodAction
  rule_text_sha256: Buffer
  is_current_match: boolean
  input_review_version: string | null
}

/**
 * The strongest match: a current removal, then a current hold. A match is current while its rule
 * keeps the wording and asks the question it was made with. A withdrawing rule whose match is no
 * longer current ranks next, so it never acts and nothing weaker publishes the post.
 */
async function readCommunityAutomodAction(
  query: TransactionQuery,
  communityId: string,
  requestId: string,
): Promise<WinningRule | null> {
  const statement = sql`
    /* readCommunityAutomodAction */
    SELECT rule.id, rule.automod_action, matched.rule_text_sha256, request.input_review_version,
      rule.automod_action IN ('hold', 'unpublish') AS is_withdrawal,
      EXISTS (
        SELECT 1 FROM agent_prompts prompt
        WHERE prompt.id = rule.id AND prompt.deleted_at IS NULL
          AND `.append(communityRuleMatchSha256('prompt.prompt', "rule.automod_action = 'approve'"))
    .append(sql` = matched.rule_text_sha256
      ) AS is_current_match
    FROM classifier_run_requests request
    JOIN classifier_run_request_matches matched ON matched.request_id = request.id
      AND matched.traversal = request.community_prompt_traversal
    JOIN community_agent_prompts rule ON rule.id = matched.community_agent_prompt_id
    WHERE request.id = ${requestId} AND rule.community_id = ${communityId}
      AND rule.deleted_at IS NULL AND rule.is_slot_allocated AND rule.deactivated_at IS NULL
    -- The action enum is declared weakest first: record only, approve, hold, unpublish.
    ORDER BY is_withdrawal DESC, is_current_match DESC, rule.automod_action DESC, rule.id ASC
    LIMIT 1
  `)
  const { rows } = await query<WinningRule>(statement)
  return rows[0] ?? null
}
