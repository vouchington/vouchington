import { searchFollowedFeed } from '@services/lists'
import { withListCommentRoots } from '@services/lists/item-row'
import { getRssFeedItemByIdCachedBatch } from '@services/entity-fetch'
import { indexById } from '@modules/utils'
import { mcpPostSchema, toMcpPosts, type McpPost } from './mcp-post-output.mts'
import { mcpRssFeedItemSchema, toMcpRssFeedItems, type McpRssFeedItem } from './mcp-rss-output.mts'
import { isAdminUser } from '@services/users'
import type { BasicUser } from '@services/users/types'
import { outcomeSchema } from '@vouchington/mcp-server/schema'
import { sanitizeTitle } from '@vouchington/mcp-server/untrusted'
import type { MergedToolSource } from './create-merged-tool.mts'
import {
  LIST_PAGE_LIMIT,
  mcpFeedItemSchema,
  toMcpListItem,
  type McpListItem,
} from './mcp-list-output.mts'
import { resolveReadableThreads } from './mcp-post-access.mts'
import { requirePrivateToolUser } from './private-user.mts'
import { pageInputProperties, pageProperties, type McpPage } from './mcp-read-output.mts'
import { findPageOrNull, INVALID_CURSOR_RESULT, type InvalidCursorResult } from './paged-search.mts'
import { clampToolLimit } from './search-system.mts'

type Args = { after?: string; limit?: number }
type Result =
  | (McpPage<McpListItem & { list_name: string }> & {
      posts: Record<string, McpPost & { root_post_type?: McpPost['post_type'] }>
      rss_feed_items: Record<string, McpRssFeedItem>
    })
  | InvalidCursorResult

const tool: MergedToolSource<Args, Result> = {
  schema: {
    description:
      'Newest additions to public lists you follow. Look up each entity_id in posts or rss_feed_items. Only the latest list is credited. Follow page_info even on empty pages.',
    parameters: {
      type: 'object',
      properties: pageInputProperties('Items', LIST_PAGE_LIMIT),
      required: [],
    },
  },
  meta: {
    audience: 'user',
    title: 'Read Followed List Feed',
    requiredScopes: ['lists:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/lists/feed' }],
    outputSchema: outcomeSchema('success', {
      ...pageProperties(mcpFeedItemSchema()),
      posts: { type: 'object', additionalProperties: mcpPostSchema('feed') },
      rss_feed_items: { type: 'object', additionalProperties: mcpRssFeedItemSchema() },
    }),
  },
  function:
    (currentUser: BasicUser) =>
    async (args: Args): Promise<Result> => {
      const viewer = await requirePrivateToolUser(currentUser)
      const page = await findPageOrNull(args.after, () =>
        searchFollowedFeed(viewer.id, {
          isAdministrator: isAdminUser(viewer),
          limit: clampToolLimit(args.limit, LIST_PAGE_LIMIT.default, LIST_PAGE_LIMIT.max),
          after: args.after,
        }),
      )
      if (!page) return INVALID_CURSOR_RESULT
      const [threads, items] = await Promise.all([
        resolveReadableThreads(
          viewer,
          page.results.flatMap(item => (item.item_type === 'post' ? [item.entity_id] : [])),
        ),
        getRssFeedItemByIdCachedBatch(
          page.results.flatMap(item =>
            item.item_type === 'rss_feed_item' ? [item.entity_id] : [],
          ),
        ),
      ])
      const [hydrated, rss_feed_items] = await Promise.all([
        toMcpPosts(threads.flatMap(thread => (thread ? [thread.post] : []))).then(indexById),
        toMcpRssFeedItems(items.filter(item => item !== null)).then(indexById),
      ])
      const posts = withListCommentRoots(hydrated, page.results)
      const results = await Promise.all(
        page.results.flatMap(item => {
          const entities = item.item_type === 'post' ? posts : rss_feed_items
          return entities[item.entity_id] ? [toFeedItem(item)] : []
        }),
      )
      return { success: true, results, posts, rss_feed_items, page_info: page.page_info }
    },
}

export default tool

async function toFeedItem(item: Awaited<ReturnType<typeof searchFollowedFeed>>['results'][number]) {
  const [entry, listName] = await Promise.all([toMcpListItem(item), sanitizeTitle(item.list_name)])
  return { ...entry, list_name: listName }
}
