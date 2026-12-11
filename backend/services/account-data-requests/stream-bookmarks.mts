import { createAsyncGeneratorFromCursor } from '@data-stores/psql'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import sql from 'sql-template-strings'

type BookmarkStream = {
  tableName: string
  predicate: string
  objectType: string
  rows: AsyncGenerator<Record<string, unknown>>
}

/** Streams bookmarks (entity relations where user is subject and is_bookmark=true). */
export function streamBookmarks(userId: string): BookmarkStream[] {
  const bookmarkRelations = entityRelationMetadatum.filter(
    m => m.subject_type === 'user' && m.is_bookmark,
  )

  return bookmarkRelations.map(relation => {
    const query = sql`/* streamBookmarks */ SELECT `
    const isSeries = relation.object_type === 'experience_series'
    query.append(isSeries ? 'visible_member.id AS object_id' : 'bookmark.object_id')
    query.append(sql`, ${relation.predicate} AS predicate, bookmark.created_at,
      ${relation.object_type} AS object_type FROM `)
    query.append(relation.table_name)
    query.append(sql` bookmark `)
    if (isSeries) {
      // Pick the earliest readable member. An empty match preserves the action with no target ID.
      query
        .append(sql`LEFT JOIN LATERAL (
          SELECT member.id FROM posts member
          WHERE member.experience_series_id = bookmark.object_id
            AND member.id >= bookmark.object_id
            AND `)
        .append(
          buildDirectPostEligibilityFilter('member', 'member', {
            currentUserId: userId,
            isModerationStaff: false,
          }),
        ).append(sql`
          ORDER BY member.id ASC LIMIT 1
        ) visible_member ON TRUE`)
    }
    query.append(sql` WHERE bookmark.subject_id = ${userId}
      AND bookmark.deleted_at IS NULL ORDER BY bookmark.created_at ASC`)

    return {
      tableName: relation.table_name,
      predicate: relation.predicate,
      objectType: relation.object_type,
      rows: createAsyncGeneratorFromCursor(query),
    }
  })
}
