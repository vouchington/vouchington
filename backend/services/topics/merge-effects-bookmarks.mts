import type { TransactionQuery } from '@data-stores/psql'
import { maintainBookmarkBloomForRelations } from '@services/entity-relations/bookmark-bloom-maintenance'
import { entityRelationMetadatum } from '@voucha/types/entities/entity-relations-metadata'
import { relationReferences } from './merge-relations.mts'

const bookmarkRelations = entityRelationMetadatum.filter(
  relation =>
    relation.is_bookmark &&
    relation.subject_type === 'user' &&
    relation.table_name in relationReferences,
)
export const topicMergeBookmarkRelationTables = bookmarkRelations.map(
  relation => relation.table_name,
)

export async function processTopicMergeBookmarkBloomPage(
  query: TransactionQuery,
  destinationId: string,
  tablePosition: number,
  afterSubjectId: string | null,
  limit: number,
): Promise<{ cursorId: string | null; hasMore: boolean }> {
  const relation = bookmarkRelations[tablePosition]
  if (!relation) return { cursorId: null, hasMore: false }
  const { rows } = await readBookmarkBloomPage(query, relation.table_name, [
    destinationId,
    afterSubjectId,
    limit,
  ])
  if (rows.length) await maintainBookmarkBloomForRelations(relation, rows)
  return { cursorId: rows.at(-1)?.subject_id ?? afterSubjectId, hasMore: rows.length === limit }
}

type BookmarkBloomRow = { subject_id: string; object_id: string }

function readBookmarkBloomPage(
  query: TransactionQuery,
  table: string,
  values: [string, string | null, number],
) {
  switch (table) {
    case 'relation__user__follow__topic':
      return query<BookmarkBloomRow>(
        `/* processTopicMergeBookmarkBloomPage */ SELECT subject_id, object_id FROM relation__user__follow__topic
      WHERE object_id = $1::uuid
        AND subject_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY subject_id LIMIT $3::integer`,
        values,
      )
    case 'relation__user__block__topic':
      return query<BookmarkBloomRow>(
        `/* processTopicMergeBookmarkBloomPage */ SELECT subject_id, object_id FROM relation__user__block__topic
      WHERE object_id = $1::uuid
        AND subject_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY subject_id LIMIT $3::integer`,
        values,
      )
    case 'relation__user__mute__topic':
      return query<BookmarkBloomRow>(
        `/* processTopicMergeBookmarkBloomPage */ SELECT subject_id, object_id FROM relation__user__mute__topic
      WHERE object_id = $1::uuid
        AND subject_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY subject_id LIMIT $3::integer`,
        values,
      )
    case 'relation__user__dismiss_recommendation__topic':
      return query<BookmarkBloomRow>(
        `/* processTopicMergeBookmarkBloomPage */ SELECT subject_id, object_id FROM relation__user__dismiss_recommendation__topic
      WHERE object_id = $1::uuid
        AND subject_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY subject_id LIMIT $3::integer`,
        values,
      )
    case 'relation__user__subscribe_posts__topic':
      return query<BookmarkBloomRow>(
        `/* processTopicMergeBookmarkBloomPage */ SELECT subject_id, object_id FROM relation__user__subscribe_posts__topic
      WHERE object_id = $1::uuid
        AND subject_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY subject_id LIMIT $3::integer`,
        values,
      )
    case 'relation__user__subscribe_rss_feed_items__topic':
      return query<BookmarkBloomRow>(
        `/* processTopicMergeBookmarkBloomPage */ SELECT subject_id, object_id FROM relation__user__subscribe_rss_feed_items__topic
      WHERE object_id = $1::uuid
        AND subject_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY subject_id LIMIT $3::integer`,
        values,
      )
    default:
      throw new Error(`Missing topic merge bookmark query for ${table}`)
  }
}
