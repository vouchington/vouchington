import { blockedAsSexualMinorsSql } from '@modules/feed-query-builders/post-publication-sexual-minors'
import sql, { type SQLStatement } from 'sql-template-strings'

/*
 * The guards of an automod reinstatement, shared by the write (`applyAutomodReinstate`) and the
 * read that decides whether moderation history offers it (`listModlogPostFacts`), so the two
 * cannot disagree. Every fragment reads the post under the alias `post`.
 */

export function notBlockedAsSexualMinorsSql(): SQLStatement {
  return sql`
  AND NOT `.append(blockedAsSexualMinorsSql('post'))
}

/**
 * A platform clearance that a community moderator may reverse: the post is rejected or held, and
 * not by a staff decision, a proof deadline or a sexual_minors rejection.
 */
export function reversibleClearanceSql(): SQLStatement {
  return sql`
  AND (post.in_review_at IS NOT NULL OR post.rejected_at IS NOT NULL)
  AND post.clearance_is_platform_override IS FALSE
  AND post.clearance_public_reason_code IS DISTINCT FROM 'proof_deadline_expired'
`.append(notBlockedAsSexualMinorsSql())
}
