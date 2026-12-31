import { clampLimit } from '@services/pagination'
import { getEntityRelationsWorkLimit } from '@services/entity-relations/work-limits'
import { read, withPrimaryReads, write } from '@data-stores/psql'
import assert from 'http-assert'
import { buildPageInfo, decodeUuidCursor, encodeCursor, isSimpleCursor } from '@modules/pagination'
import { sliceRawKeysetPage } from '@vouchington/pagination'
import sql from 'sql-template-strings'
import { getListItemStorageConfig } from './catalog.mts'
import type { ListItemType } from './types.mts'
import { rowToListItem } from './item-row.mts'
import { listPostDiscoveryFilter } from './listable.mts'
import { candidatePostFacts } from './item-facts.mts'
import {
  appendReadPredicate,
  unreadListWindow,
  appendListReadState,
  type ListItemReadOptions,
} from './read-bookmark-sql.mts'
export { addListItem, addListItems } from './add-item.mts'

type ListItemPageRow = Record<string, unknown> & {
  id: string
  item_type: ListItemType
  root_post_type?: string | null
  raw_end_id?: string | null
}

export async function removeListItem(
  listId: string,
  itemType: ListItemType,
  entityId: string,
): Promise<void> {
  const { table } = getListItemStorageConfig(itemType)

  const { rows } = await write(
    table === 'user_list_posts'
      ? `/* removeListItem */
    UPDATE user_list_posts
    SET removed_at = NOW()
    WHERE user_list_id = $1
      AND post_id = $2
      AND removed_at IS NULL
    RETURNING id
    `
      : `/* removeListItem */
    UPDATE user_list_rss_feed_items
    SET removed_at = NOW()
    WHERE user_list_id = $1
      AND rss_feed_item_id = $2
      AND removed_at IS NULL
    RETURNING id
    `,
    [listId, entityId],
  )
  assert(rows.length > 0, 404, 'List item not found')
}

export async function searchListItems(
  listId: string,
  options: {
    limit?: number
    after?: string
    mediaType?: string
    read?: boolean
    currentUserId?: string
    isAdministrator?: boolean
    includeRootPostType?: boolean
  } = {},
) {
  const requestedLimit = options.limit ?? clampLimit(undefined, 20)
  assert(Number.isInteger(requestedLimit), 422, 'limit must be an integer')
  assert(requestedLimit > 0 && requestedLimit <= 100, 422, 'limit must be between 1 and 100')
  const limit = clampLimit(requestedLimit, 20)

  const unread = options.read === false && !!options.currentUserId
  const candidateLimit = unread ? getEntityRelationsWorkLimit('unread_candidate_limit') : limit
  const rawLimit = candidateLimit + 1
  let afterId: string | undefined
  if (options.after) {
    afterId = decodeUuidCursor(
      options.after,
      isSimpleCursor,
      'Invalid cursor format: expected id cursor',
    ).id
  }

  // Merge the bounded index walks before checking read state for the unread view.
  const query = sql`/* searchListItems */ WITH `
  if (unread && options.currentUserId) {
    query.append(
      unreadListWindow(listId, options.currentUserId, afterId, candidateLimit, !!options.mediaType),
    )
  }
  query.append(sql`candidate_page AS MATERIALIZED (
    SELECT page.id, page.list_id, page.item_type, page.entity_id, page.order_index,
           page.created_at, page.media_type, page.entity_label, page.label_markdown,
           page.label_summary`)
  if (options.includeRootPostType) query.append(sql`, page.root_post_type`)
  query.append(sql` FROM `)
  // Walk survivors in cursor order so a full page stops further visibility and label probes.
  if (unread) query.append(sql`(SELECT * FROM unread_keys ORDER BY id DESC) k CROSS JOIN LATERAL `)
  query.append(sql`(`)
  const candidates = unread ? { ...options, read: undefined, unreadKeys: true } : options
  if (!options.mediaType) {
    appendPostListArm(query, listId, afterId, rawLimit, candidates)
    query.append(sql` UNION ALL `)
  }
  appendRssListArm(query, listId, afterId, rawLimit, candidates)
  query.append(sql`) page `)
  query.append(unread ? sql`ORDER BY k.id DESC` : sql`ORDER BY page.id DESC`)
  query.append(sql` LIMIT ${limit + 1}
  )`)

  const viewer = options.currentUserId
  appendListReadState(query, viewer, unread)

  const readPage = () => read<ListItemPageRow>(query)
  const { rows: pageRows } = await (viewer ? withPrimaryReads(readPage) : readPage())
  const rawEndId = pageRows[0]?.raw_end_id
  const { window, hasMore } = sliceRawKeysetPage(
    pageRows.filter(row => row.id),
    limit,
  )
  const results = window.map(row => ({
    ...rowToListItem(row, row.item_type),
    ...(options.includeRootPostType && row.item_type === 'post'
      ? { root_post_type: row.root_post_type ?? undefined }
      : {}),
  }))

  const pageInfo = buildPageInfo(window, {
    hasNextPage: hasMore,
    getCursor: row => ({ id: row.id }),
  })
  if (!hasMore && rawEndId) {
    pageInfo.has_next_page = true
    pageInfo.end_cursor = encodeCursor({ id: rawEndId })
  }
  return { results, page_info: pageInfo }
}
function appendPostListArm(
  query: ReturnType<typeof sql>,
  listId: string,
  afterId: string | undefined,
  rawLimit: number,
  options: ListItemReadOptions & { isAdministrator?: boolean },
): void {
  query.append(sql`(
    SELECT li.id, ${listId}::uuid AS list_id, 'post'::user_list_item_types AS item_type,
           li.post_id AS entity_id, li.order_index, li.created_at, NULL::text AS media_type, `)
  query.append(candidatePostFacts)
  if (options.includeRootPostType) query.append(sql`, root_post.post_type::text AS root_post_type`)
  query.append(sql`
    FROM user_list_posts li
    JOIN posts candidate_post ON candidate_post.id = li.post_id
    JOIN posts root_post ON root_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
    WHERE li.user_list_id = ${listId}::uuid
      AND li.removed_at IS NULL`)
  if (options.unreadKeys) query.append(sql` AND li.id = k.id AND li.post_id = k.post_id`)
  if (afterId) query.append(sql` AND li.id < ${afterId}::uuid`)
  query
    .append(sql` AND `)
    .append(listPostDiscoveryFilter(options.currentUserId, options.isAdministrator === true))
  appendReadPredicate(query, 'post', options)
  query.append(sql`
    ORDER BY li.id DESC
    LIMIT ${rawLimit}
  )`)
}

function appendRssListArm(
  query: ReturnType<typeof sql>,
  listId: string,
  afterId: string | undefined,
  rawLimit: number,
  options: ListItemReadOptions & { mediaType?: string },
): void {
  query.append(sql`(
    SELECT li.id, ${listId}::uuid AS list_id, 'rss_feed_item'::user_list_item_types AS item_type,
           li.rss_feed_item_id AS entity_id, li.order_index, li.created_at,
           rfi.media_type::text AS media_type,
           COALESCE(NULLIF(BTRIM(rfi.data->>'title'), ''), article_url.url) AS entity_label,
           NULL::text AS label_markdown, NULL::text AS label_summary`)
  if (options.includeRootPostType) query.append(sql`, NULL::text AS root_post_type`)
  query.append(sql`
    FROM user_list_rss_feed_items li
    JOIN rss_feed_items rfi ON rfi.id = li.rss_feed_item_id AND rfi.deleted_at IS NULL
    JOIN urls article_url ON article_url.id = rfi.url_id
    WHERE li.user_list_id = ${listId}::uuid
      AND li.removed_at IS NULL
      AND EXISTS (
        SELECT 1 FROM rss_feed_item_sources source
        JOIN rss_feeds feed ON feed.id = source.rss_feed_id
          AND feed.deleted_at IS NULL AND feed.is_enabled = true
        WHERE source.rss_feed_item_id = rfi.id
      )`)
  if (afterId) query.append(sql` AND li.id < ${afterId}::uuid`)
  if (options.unreadKeys)
    query.append(sql` AND li.id = k.id AND li.rss_feed_item_id = k.rss_feed_item_id`)
  if (options.mediaType) query.append(sql` AND rfi.media_type::text = ${options.mediaType}`)
  appendReadPredicate(query, 'rss_feed_item', options)
  query.append(sql`
    ORDER BY li.id DESC
    LIMIT ${rawLimit}
  )`)
}
