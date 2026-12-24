import { read, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type ModlogAutomodRule = {
  action_id: string
  /** The rule's wording, or null when the rule has changed since it acted. */
  rule_text: string | null
}

/**
 * The community rule behind each automod entry on one page of moderation history.
 *
 * A review row records only its latest automod action, so an entry names a rule only when it is
 * the one that action wrote: automod's first entry of that type for the post at or after the flag,
 * which shares the flag's transaction. Earlier entries have no recorded rule and are left out.
 */
export async function listModlogAutomodRules(
  input: { communityId: string; actionIds: string[]; moderationSystemUsername: string },
  options: QueryOptions = {},
): Promise<ModlogAutomodRule[]> {
  const { communityId, moderationSystemUsername } = input
  if (input.actionIds.length === 0) return []
  const { rows } = await read<ModlogAutomodRule>(
    sql`/* listModlogAutomodRules */
      SELECT action.id AS action_id,
        CASE WHEN prompt.deleted_at IS NULL AND prompt.updated_at <= review.automod_flagged_at
          THEN LEFT(prompt.prompt, 200) END AS rule_text
      FROM moderator_actions action
      JOIN community_post_reviews review
        ON review.community_id = action.community_id AND review.post_id = action.post_id
      JOIN agent_prompts prompt ON prompt.id = review.automod_community_agent_prompt_id
      JOIN users actor ON actor.id = action.actor_user_id
        AND actor.username = ${moderationSystemUsername}
        AND actor.platform_account_kind = 'system'
      WHERE action.id = ANY(${input.actionIds}::uuid[])
        AND action.community_id = ${communityId}
        AND action.action_type::text = CASE review.automod_action
          WHEN 'unpublish' THEN 'remove' WHEN 'hold' THEN 'hold' WHEN 'approve' THEN 'approve' END
        AND action.id >= fn_min_uuidv7(review.automod_flagged_at)
        AND NOT EXISTS (
          SELECT 1 FROM moderator_actions earlier
          WHERE earlier.post_id = action.post_id
            AND earlier.community_id = action.community_id
            AND earlier.actor_user_id = action.actor_user_id
            AND earlier.action_type = action.action_type
            AND earlier.id >= fn_min_uuidv7(review.automod_flagged_at)
            AND earlier.id < action.id
        )`,
    options,
  )
  return rows
}
