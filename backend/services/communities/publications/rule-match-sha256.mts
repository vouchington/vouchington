import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * SQL for the digest a stored rule match carries: the rule's wording and the question it answered.
 * A match acts only while both still hold, so a `fits` match never holds or removes a post, and a
 * `breaks` match never approves one. Both arguments are fixed SQL over trusted column names.
 */
export function communityRuleMatchSha256(textSql: string, fitsSql: string): SQLStatement {
  const wording = `sha256(convert_to(${textSql}, 'UTF8'))`
  return sql``.append(
    `CASE WHEN ${fitsSql} THEN sha256(${wording} || '\\x01'::bytea) ELSE ${wording} END`,
  )
}
