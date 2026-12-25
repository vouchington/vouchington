import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * The match marks a problem. An Approve rule match says the post passed, so it does not. Reads the
 * agent moderation under the alias `am`; whether the row still stands (`deleted_at`) is the
 * caller's condition.
 */
export function agentModerationMarksProblemSql(): SQLStatement {
  return sql`(am.is_flagged AND am.rule_question IS DISTINCT FROM 'fits')`
}
