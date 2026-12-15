import { assertSafeSqlAlias } from '@modules/utils/sql-alias'
import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Scalar subquery: the id of the story's official item when it is live and passes
 * `memberEligibility`, else NULL. A key lookup on `stories` and the item, never a story scan.
 * `memberAlias` is the member table alias `memberEligibility` refers to; it must not be in scope
 * in the caller.
 */
export function storyOfficialItemIdSql({
  storyIdSql,
  memberAlias,
  memberEligibility,
}: {
  storyIdSql: SQLStatement
  memberAlias: string
  memberEligibility: SQLStatement
}): SQLStatement {
  assertSafeSqlAlias(memberAlias)
  // Resolve the story first so eligibility joins cannot probe every candidate for its official ID.
  const query = sql`(SELECT `
  query.append(`${memberAlias}.id
    FROM (
      SELECT id, official_rss_feed_item_id FROM stories
      WHERE id = `)
  query.append(storyIdSql)
  query.append(` AND deleted_at IS NULL AND official_rss_feed_item_id IS NOT NULL
      LIMIT 1
    ) story_official
    JOIN rss_feed_items ${memberAlias}
      ON ${memberAlias}.id = story_official.official_rss_feed_item_id
      AND ${memberAlias}.story_id = story_official.id
    WHERE ${memberAlias}.deleted_at IS NULL AND `)
  query.append(memberEligibility)
  query.append(`)`)
  return query
}
