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
import { getTopicByAnyCachedBatch } from './get-cached.mts'
import type { Topic } from './types.mts'

export const topicHierarchyPaginationParser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { min: 1, max: 100, default: 25 },
})

type Pagination = { after?: string | undefined; limit?: number | undefined }
type HierarchyPage = { results: Topic[]; page_info: PageInfo; total_count: number }

function parsePage(direction: 'parents' | 'children', topicId: string, pagination: Pagination) {
  const scope = `topic-${direction}:${topicId}:id-asc`
  const afterId =
    pagination.after !== undefined
      ? decodeScopedUuidCursor(pagination.after, scope, 'Invalid cursor format').id
      : null
  const { limit } = topicHierarchyPaginationParser.parse(pagination, getPaginationLimits())
  return { direction, topicId, scope, afterId, limit }
}

/** Validate both cursors synchronously before starting either streamed field. */
export function getTopicHierarchyPages(topicId: string, parents: Pagination, children: Pagination) {
  const parentPage = parsePage('parents', topicId, parents)
  const childPage = parsePage('children', topicId, children)
  return { parents: getHierarchyPage(parentPage, {}), children: getHierarchyPage(childPage, {}) }
}

export async function getTopicParentsPage(
  topicId: string,
  pagination: Pagination = {},
  options: QueryOptions = {},
) {
  return getHierarchyPage(parsePage('parents', topicId, pagination), options)
}

export async function getTopicChildrenPage(
  topicId: string,
  pagination: Pagination = {},
  options: QueryOptions = {},
) {
  return getHierarchyPage(parsePage('children', topicId, pagination), options)
}

async function getHierarchyPage(
  { direction, topicId, scope, afterId, limit }: ReturnType<typeof parsePage>,
  options: QueryOptions,
): Promise<HierarchyPage> {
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
  const page = read<{ id: string }>(query, undefined, options)
  // A supplied executor or client may use a single transaction connection.
  if (options.query || options.client) await page
  const [{ rows }, totals] = await Promise.all([
    page,
    read<{ total: string }>(count, undefined, options),
  ])
  const ids = rows.slice(0, limit).map(row => row.id)
  // A caller's transaction can hold rows the shared cache cannot see.
  const topics = !ids.length
    ? []
    : options.query || options.client
      ? await getTopicsByAnyBatch(ids, options)
      : await getTopicByAnyCachedBatch(ids)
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
