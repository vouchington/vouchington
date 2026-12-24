import sql, { type SQLStatement } from 'sql-template-strings'

/*
 * The guards of an automod reinstatement, shared by the write (`applyAutomodReinstate`) and the
 * read that decides whether moderation history offers it (`listModlogPostFacts`), so the two
 * cannot disagree. Every fragment reads the post under the alias `post`.
 */

/**
 * True for a post blocked for sexual content involving minors. The latest completed openai_omni
 * result for its current content decides, whatever the policy revision (UUIDv7 ids order results
 * by decision time). Retention can delete an earlier revision's result, so with none left the
 * reason recorded on the post decides.
 */
export function blockedAsSexualMinorsSql(): SQLStatement {
  return sql`
  COALESCE(
    (
      SELECT disposition.disposition = 'reject' AND disposition.reason_code = 'sexual_minors'
      FROM post_moderation_versions version
      JOIN post_moderation_dispositions disposition ON disposition.version_id = version.id
      WHERE version.post_id = post.id
        AND version.content_sha256 = post.llm_moderation_content_sha256
        AND disposition.source = 'openai_omni'
        AND disposition.disposition <> 'incomplete'
      ORDER BY disposition.id DESC
      LIMIT 1
    ),
    post.clearance_public_reason_code IS NOT DISTINCT FROM 'deterministic_policy_block'
  )
`
}

export function notBlockedAsSexualMinorsSql(): SQLStatement {
  return sql`
  AND NOT `.append(blockedAsSexualMinorsSql())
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
