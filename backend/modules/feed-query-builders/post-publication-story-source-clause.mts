import sql, { type SQLStatement } from 'sql-template-strings'
import { itemHasDiscoverableSourceSql } from './discoverability-sql.mts'

export function buildStorySourceAccessClause(rootAlias: string): SQLStatement {
  return sql`(`
    .append(`${rootAlias}.post_type <> 'story' OR EXISTS (
      SELECT 1
      FROM LATERAL ( -- fences the OR branch into a per-row probe, not a hashed SubPlan over every item
        SELECT story_link.story_id FROM story_posts story_link
        WHERE story_link.post_id = ${rootAlias}.id
        LIMIT 1
      ) post_story
      JOIN stories publication_story
        ON publication_story.id = post_story.story_id
       AND publication_story.deleted_at IS NULL
      JOIN rss_feed_items story_item
        ON story_item.story_id = publication_story.id
       AND story_item.deleted_at IS NULL
      WHERE `)
    .append(itemHasDiscoverableSourceSql('story_item.id')).append(sql`
    )
  )`)
}
