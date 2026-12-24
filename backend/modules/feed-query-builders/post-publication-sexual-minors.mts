import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * True for a post blocked for sexual content involving minors. The latest completed openai_omni
 * result for its current content decides, whatever the policy revision (UUIDv7 ids order results
 * by decision time). Retention can delete an earlier revision's result, so with none left the
 * reason recorded on the post decides. `postAlias` names the joined `posts` row.
 */
export function blockedAsSexualMinorsSql(postAlias: string): SQLStatement {
  return sql`
  COALESCE(
    (
      SELECT disposition.disposition = 'reject' AND disposition.reason_code = 'sexual_minors'
      FROM post_moderation_versions version
      JOIN post_moderation_dispositions disposition ON disposition.version_id = version.id
      WHERE version.post_id = `
    .append(`${postAlias}.id`)
    .append(sql`
        AND version.content_sha256 = `)
    .append(`${postAlias}.llm_moderation_content_sha256`)
    .append(sql`
        AND disposition.source = 'openai_omni'
        AND disposition.disposition <> 'incomplete'
      ORDER BY disposition.id DESC
      LIMIT 1
    ),
    `)
    .append(`${postAlias}.clearance_public_reason_code`)
    .append(sql` IS NOT DISTINCT FROM 'deterministic_policy_block'
  )
`)
}
