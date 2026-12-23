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
import { getTopicHierarchyEdgesCached } from './hierarchy-cached.mts'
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

/**
 * The topic page's two lists. Validates both cursors synchronously before starting either streamed
 * field. First pages share the cached edges and one hydration; a page after a cursor reads live.
 */
export function getTopicHierarchyPages(topicId: string, parents: Pagination, children: Pagination) {
  const parentPage = parsePage('parents', topicId, parents)
  const childPage = parsePage('children', topicId, children)
  const firstPages = [parentPage, childPage].filter(page => !page.afterId)
  const cached = firstPages.length ? getFirstPages(topicId, firstPages) : undefined
  const load = (page: ReturnType<typeof parsePage>) =>
    page.afterId ? getHierarchyPage(page, {}) : cached!.then(pages => pages.get(page.direction)!)
  return { parents: load(parentPage), children: load(childPage) }
}

async function getFirstPages(topicId: string, pages: ReturnType<typeof parsePage>[]) {
  const edges = await getTopicHierarchyEdgesCached(topicId)
  const listed = pages.map(page => {
    const parents = page.direction === 'parents'
    const ids = (parents ? edges.parent_ids : edges.child_ids).slice(0, page.limit + 1)
    return { ...page, ids, total: parents ? edges.parent_total : edges.child_total }
  })
  const wanted = listed.flatMap(page => page.ids.slice(0, page.limit))
  const topics = wanted.length ? await getTopicByAnyCachedBatch(wanted) : []
  const byId = new Map(topics.flatMap(topic => (topic ? [[topic.id, topic] as const] : [])))
  return new Map(
    listed.map(({ direction, scope, limit, ids, total }) => {
      const results = ids.slice(0, limit).map(id => byId.get(id) ?? null)
      return [direction, buildPage(scope, limit, ids, results, total)]
    }),
  )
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
  const ids = rows.map(row => row.id)
  const pageIds = ids.slice(0, limit)
  // A caller's transaction can hold rows the shared cache cannot see.
  const topics = !pageIds.length
    ? []
    : options.query || options.client
      ? await getTopicsByAnyBatch(pageIds, options)
      : await getTopicByAnyCachedBatch(pageIds)
  return buildPage(scope, limit, ids, topics, Number(totals.rows[0]!.total))
}

/** `ids` holds up to one more than `limit`, which marks a following page. */
function buildPage(
  scope: string,
  limit: number,
  ids: string[],
  topics: (Topic | null | undefined)[],
  total: number,
): HierarchyPage {
  const pageIds = ids.slice(0, limit)
  const hasNextPage = ids.length > limit
  return {
    results: topics.filter((topic): topic is Topic => topic != null),
    total_count: total,
    page_info: {
      has_next_page: hasNextPage,
      start_cursor: pageIds[0] ? encodeScopedUuidCursor(pageIds[0], scope) : null,
      end_cursor: hasNextPage ? encodeScopedUuidCursor(pageIds.at(-1)!, scope) : null,
    },
  }
}
