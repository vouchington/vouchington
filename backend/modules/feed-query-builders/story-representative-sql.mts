import sql, { type SQLStatement } from 'sql-template-strings'

const SAFE_SQL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * The id of the RSS item that represents a story among the members `memberEligibility` accepts:
 * the story's official item, then the highest `COALESCE(votes_score_sort, 0)`, then the highest id.
 *
 * Each lookup is bounded regardless of story size. The official item is read by key; the fallback
 * walks `idx_rss_feed_items__story_id__votes_score_sort__id` in rule order and stops at the first
 * eligible member (`LIMIT 1`), so it reads only the ineligible members ranked above that member.
 * Callers show a row only when its id equals this value, which never depends on a page cursor.
 *
 * `memberAlias` names the member table in both subqueries and is the alias `memberEligibility`
 * receives; it must not already be in scope in the caller. `storyIdSql` is the caller's story id.
 * The eligibility callback runs twice because each subquery needs its own parameter list.
 */
export function storyRepresentativeItemIdSql({
  storyIdSql,
  memberAlias,
  memberEligibility,
}: {
  storyIdSql: SQLStatement
  memberAlias: string
  memberEligibility: (memberAlias: string) => SQLStatement
}): SQLStatement {
  if (!SAFE_SQL_IDENTIFIER.test(memberAlias)) {
    throw new Error(`Unsafe SQL alias: ${memberAlias}`)
  }
  const query = sql`COALESCE((
    SELECT `
  query.append(`${memberAlias}.id
    FROM stories story_official
    JOIN rss_feed_items ${memberAlias}
      ON ${memberAlias}.id = story_official.official_rss_feed_item_id
      AND ${memberAlias}.story_id = story_official.id
    WHERE story_official.id = `)
  query.append(storyIdSql)
  query.append(`
      AND story_official.deleted_at IS NULL
      AND ${memberAlias}.deleted_at IS NULL
      AND `)
  query.append(memberEligibility(memberAlias))
  query.append(`
  ), (
    SELECT ${memberAlias}.id
    FROM rss_feed_items ${memberAlias}
    WHERE ${memberAlias}.story_id = `)
  query.append(storyIdSql)
  query.append(`
      AND ${memberAlias}.deleted_at IS NULL
      AND `)
  query.append(memberEligibility(memberAlias))
  query.append(`
    ORDER BY COALESCE(${memberAlias}.votes_score_sort, 0) DESC, ${memberAlias}.id DESC
    LIMIT 1
  ))`)
  return query
}
