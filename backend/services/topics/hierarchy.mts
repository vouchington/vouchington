import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import {
  createPaginationParser,
  decodeScopedUuidCursor,
  encodeScopedUuidCursor,
} from '@modules/pagination'
import { getPaginationLimits } from '@services/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import sql from 'sql-template-strings'
import { getTopicsByAnyBatch } from './get-batch.mts'
import type { Topic } from './types.mts'

export const topicHierarchyPaginationParser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { min: 1, max: 100, default: 25 },
})

type Pagination = { after?: string | undefined; limit?: number | undefined }
type HierarchyPage = { results: Topic[]; page_info: PageInfo; total_count: number }

export function getTopicParentsPage(
  topicId: string,
  pagination: Pagination = {},
  options: QueryOptions = {},
) {
  return getHierarchyPage('parents', topicId, pagination, options)
}

export function getTopicChildrenPage(
  topicId: string,
  pagination: Pagination = {},
  options: QueryOptions = {},
) {
  return getHierarchyPage('children', topicId, pagination, options)
}

async function getHierarchyPage(
  direction: 'parents' | 'children',
  topicId: string,
  pagination: Pagination,
  options: QueryOptions,
): Promise<HierarchyPage> {
  const scope = `topic-${direction}:${topicId}:id-asc`
  const afterId =
    pagination.after !== undefined
      ? decodeScopedUuidCursor(pagination.after, scope, 'Invalid cursor format').id
      : null
  const { limit } = topicHierarchyPaginationParser.parse(pagination, getPaginationLimits())
  const parents = direction === 'parents'
  const query = parents
    ? sql`/* getTopicParentIdPage */ SELECT object_id AS id FROM relation__topic__parent__topic r
        JOIN topics t ON t.id = r.object_id
        WHERE r.subject_id = ${topicId} AND r.deleted_at IS NULL
          AND t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL`
    : sql`/* getTopicChildIdPage */ SELECT subject_id AS id FROM relation__topic__parent__topic r
        JOIN topics t ON t.id = r.subject_id
        WHERE r.object_id = ${topicId} AND r.deleted_at IS NULL
          AND t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL`
  if (afterId)
    query.append(parents ? sql` AND object_id > ${afterId}` : sql` AND subject_id > ${afterId}`)
  query.append(sql` ORDER BY id ASC LIMIT ${limit + 1}`)
  const count = parents
    ? sql`/* countTopicParents */ SELECT count(*) AS total FROM relation__topic__parent__topic r
        JOIN topics t ON t.id = r.object_id
        WHERE r.subject_id = ${topicId} AND r.deleted_at IS NULL
          AND t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL`
    : sql`/* countTopicChildren */ SELECT count(*) AS total FROM relation__topic__parent__topic r
        JOIN topics t ON t.id = r.subject_id
        WHERE r.object_id = ${topicId} AND r.deleted_at IS NULL
          AND t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL`
  const { rows } = await read<{ id: string }>(query, undefined, options)
  const totals = await read<{ total: string }>(count, undefined, options)
  const ids = rows.slice(0, limit).map(row => row.id)
  const topics = ids.length ? await getTopicsByAnyBatch(ids, options) : []
  const hasNextPage = rows.length > limit
  return {
    results: topics.filter((topic): topic is Topic => topic != null),
    total_count: Number(totals.rows[0]!.total),
    page_info: {
      has_next_page: hasNextPage,
      start_cursor: ids[0] ? encodeScopedUuidCursor(ids[0], scope) : null,
      end_cursor: hasNextPage ? encodeScopedUuidCursor(ids.at(-1)!, scope) : null,
    },
  }
}
