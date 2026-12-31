import { searchListItems } from '@services/lists'
import { isAdminUser } from '@services/users'
import type { ToolInvocationContext } from '@services/openai-agents/tool-types'
import type { MergedToolSource } from './create-merged-tool.mts'
import type { BasicUser } from '@services/users/types'
import { loadReadableList } from './list-read-access.mts'
import {
  LIST_NOT_FOUND,
  LIST_PAGE_LIMIT,
  mcpListItemSchema,
  toMcpListItem,
  type McpListItem,
} from './mcp-list-output.mts'
import { resolveReadableThreads } from './mcp-post-access.mts'
import { pageInputProperties, pageProperties, type McpPage } from './mcp-read-output.mts'
import { findPageOrNull, INVALID_CURSOR_RESULT, type InvalidCursorResult } from './paged-search.mts'
import { outcomeSchema } from '@vouchington/mcp-server/schema'
import { clampToolLimit } from './search-system.mts'

type ToolArgs = {
  list_id: string
  media_type?: string
  limit?: number
  after?: string
  read?: boolean
}

type ToolResult = McpPage<McpListItem> | typeof LIST_NOT_FOUND | InvalidCursorResult

const { default: defaultLimit, max } = LIST_PAGE_LIMIT

const tool: MergedToolSource<ToolArgs, ToolResult> = {
  schema: {
    description:
      "List a readable list's posts and RSS items, newest first. entity_label identifies each item in presentation; read entity_id with read_posts (option details) or read_rss_feed_item (option details). Access follows read_my_lists (option get). Unreadable posts are omitted. Follow page_info even when a page is short or empty. media_type filters RSS items only.",
    parameters: {
      type: 'object',
      properties: {
        list_id: { type: 'string', format: 'uuid' },
        media_type: { type: 'string' },
        read: {
          type: 'boolean',
          description: 'Filter posts and RSS items by your read bookmarks.',
        },
        ...pageInputProperties('Items', LIST_PAGE_LIMIT),
      },
      required: ['list_id'],
    },
  },
  meta: {
    audience: 'user',
    title: 'Get List Items',
    requiredScopes: ['lists:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/lists/:id/items' }],
    outputSchema: outcomeSchema('success', pageProperties(mcpListItemSchema())),
  },
  function:
    (currentUser: BasicUser) =>
    async (args: ToolArgs, invocationContext?: ToolInvocationContext): Promise<ToolResult> => {
      const list = await loadReadableList(currentUser, args.list_id, invocationContext)
      if (!list) return LIST_NOT_FOUND
      const page = await findPageOrNull(args.after, () =>
        searchListItems(list.id, {
          limit: clampToolLimit(args.limit, defaultLimit, max),
          after: args.after,
          mediaType: args.media_type,
          currentUserId: currentUser.id,
          isAdministrator: isAdminUser(currentUser),
          ...(args.read !== undefined && { read: args.read }),
        }),
      )
      if (!page) return INVALID_CURSOR_RESULT
      // One batch read for the whole page, never a lookup per item.
      const postItems = page.results.filter(item => item.item_type === 'post')
      const threads = await resolveReadableThreads(
        currentUser,
        postItems.map(item => item.entity_id),
      )
      const hidden = new Set(postItems.filter((_, index) => !threads[index]))
      return {
        success: true,
        results: await Promise.all(
          page.results.flatMap(item => (hidden.has(item) ? [] : [toMcpListItem(item)])),
        ),
        // The cursor comes from the unfiltered page, so it advances past every hidden item.
        page_info: page.page_info,
      }
    },
}

export default tool
