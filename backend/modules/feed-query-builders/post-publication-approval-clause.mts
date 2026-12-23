import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * The community's approval, or, when `ownCandidateAlias` is given, the viewer being the author of
 * the root post that is itself the candidate. That admits the author to their own post while it
 * waits for approval or is held by automod. A rejected or removed review still fails the caller's
 * other conditions, and platform rejection fails here. Comments under the post stay gated.
 */
export function buildApprovalClause(
  rootAlias: string,
  currentUserId: string | null,
  ownCandidateAlias: string | undefined,
): SQLStatement {
  const approved = sql`publication_review.approved_at IS NOT NULL`
  if (!ownCandidateAlias) return approved
  return sql`(`
    .append(approved)
    .append(sql` OR (`)
    .append(`${ownCandidateAlias}.id = ${rootAlias}.id`)
    .append(` AND ${rootAlias}.rejected_at IS NULL`)
    .append(` AND ${rootAlias}.created_by_id = `)
    .append(sql`${currentUserId}`)
    .append(sql`))`)
}
