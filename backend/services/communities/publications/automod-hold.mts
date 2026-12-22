import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Why a waiting post was held: the automod rule, or null for the rule once it is hard-deleted. */
export type CommunityAutomodHold = { rule_id: string | null; rule_text: string | null }

/**
 * The automod holds among a page of posts waiting for approval, by post id. Rules have no name, so
 * the start of the rule text identifies one.
 */
export async function getAutomodHoldsByPostId(
  postIds: string[],
): Promise<Map<string, CommunityAutomodHold>> {
  if (postIds.length === 0) return new Map()
  const { rows } = await read<CommunityAutomodHold & { post_id: string }>(sql`
    /* getAutomodHoldsByPostId */
    SELECT cpr.post_id, cpr.automod_community_agent_prompt_id AS rule_id,
      LEFT(hold_rule.prompt, 200) AS rule_text
    FROM community_post_reviews cpr
    LEFT JOIN agent_prompts hold_rule ON hold_rule.id = cpr.automod_community_agent_prompt_id
    WHERE cpr.post_id = ANY(${postIds}::uuid[])
      AND cpr.automod_action = 'hold'
  `)
  return new Map(rows.map(({ post_id, ...hold }) => [post_id, hold]))
}
