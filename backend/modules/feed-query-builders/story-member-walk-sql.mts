import sql, { type SQLStatement } from 'sql-template-strings'
import { assertSafeSqlAlias } from './story-sql-alias.mts'

/**
 * Subquery over a story's live members passing `memberEligibility`, in the order
 * `COALESCE(votes_score_sort, 0) DESC, id DESC`, stopping after `limit` rows. It walks
 * `idx_rss_feed_items__story_id__votes_score_sort__id`, so it reads `limit` rows plus the
 * ineligible members ranked above the last one it returns. `selectSql` and `limit` are trusted
 * code, never user text. `memberAlias` is the member table alias `memberEligibility` refers to;
 * it must not be in scope in the caller.
 */
export function storyMemberWalkSql({
  selectSql,
  storyIdSql,
  memberAlias,
  memberEligibility,
  limit,
}: {
  selectSql: string
  storyIdSql: SQLStatement
  memberAlias: string
  memberEligibility: SQLStatement
  limit: number
}): SQLStatement {
  assertSafeSqlAlias(memberAlias)
  if (!Number.isInteger(limit) || limit < 0) throw new Error(`Invalid story walk limit: ${limit}`)
  const query = sql`(SELECT `
  query.append(`${selectSql}
    FROM rss_feed_items ${memberAlias}
    WHERE ${memberAlias}.story_id = `)
  query.append(storyIdSql)
  query.append(`
      AND ${memberAlias}.deleted_at IS NULL
      AND `)
  query.append(memberEligibility)
  query.append(`
    ORDER BY COALESCE(${memberAlias}.votes_score_sort, 0) DESC, ${memberAlias}.id DESC
    LIMIT ${limit})`)
  return query
}
