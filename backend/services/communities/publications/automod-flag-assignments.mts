import sql, { type SQLStatement } from 'sql-template-strings'

/** The action shares its statement's timestamp with any `unpublished_at` it sets. */
export function automodFlagAssignments(
  action: 'approve' | 'hold' | 'unpublish',
  contentSha256: Buffer,
  ruleId: string,
): SQLStatement {
  return sql`,
          automod_action = ${action},
          automod_community_agent_prompt_id = ${ruleId},
          automod_flagged_at = CURRENT_TIMESTAMP,
          automod_flagged_content_sha256 = ${contentSha256}`
}
