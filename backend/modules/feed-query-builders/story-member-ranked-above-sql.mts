import { assertSafeSqlAlias } from '@modules/utils/sql-alias'
import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Boolean subquery: whether the story has a live member passing `memberEligibility` that ranks
 * above a given item in `COALESCE(votes_score_sort, 0) DESC, id DESC` order. `itemScoreSql` is the
 * item's `COALESCE(votes_score_sort, 0)` and `itemIdSql` its id.
 *
 * The row comparison is an index condition on `idx_rss_feed_items__story_id__votes_score_sort__id`,
 * so the probe reads only members ranked above the item and stops at the first eligible one. It
 * asks one question about one item, so its cost does not depend on how many rows the caller
 * evaluates it for or on the size of the story below the item. `memberAlias` is the member table
 * alias `memberEligibility` refers to; it must not be in scope in the caller.
 */
export function storyMemberRankedAboveSql({
  storyIdSql,
  itemScoreSql,
  itemIdSql,
  memberAlias,
  memberEligibility,
}: {
  storyIdSql: SQLStatement
  itemScoreSql: SQLStatement
  itemIdSql: SQLStatement
  memberAlias: string
  memberEligibility: SQLStatement
}): SQLStatement {
  assertSafeSqlAlias(memberAlias)
  const score = `COALESCE(${memberAlias}.votes_score_sort, 0)`
  const query = sql`EXISTS (SELECT 1 FROM rss_feed_items `
  query.append(`${memberAlias}
    WHERE ${memberAlias}.story_id = `)
  query.append(storyIdSql)
  query.append(`
      AND ${memberAlias}.deleted_at IS NULL
      AND ROW(${score}, ${memberAlias}.id) > ROW(`)
  query.append(itemScoreSql)
  query.append(sql`, `)
  query.append(itemIdSql)
  query.append(`)
      AND `)
  query.append(memberEligibility)
  query.append(`
    ORDER BY ${score} DESC, ${memberAlias}.id DESC
    LIMIT 1)`)
  return query
}
