import { searchFollowedFeed } from '@services/lists'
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
import { pageInputProperties, pageProperties, type McpPage } from './mcp-read-output.mts'
import { findPageOrNull, INVALID_CURSOR_RESULT, type InvalidCursorResult } from './paged-search.mts'
import { clampToolLimit } from './search-system.mts'

type Args = { after?: string; limit?: number }
type Result = McpPage<McpListItem & { list_name: string }> | InvalidCursorResult

const tool: MergedToolSource<Args, Result> = {
  schema: {
    description:
      'Recent additions to public lists you follow, newest first. Each item names the most recent list that added it.',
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
    outputSchema: outcomeSchema('success', pageProperties(mcpFeedItemSchema())),
  },
  function:
    (currentUser: BasicUser) =>
    async (args: Args): Promise<Result> => {
      const page = await findPageOrNull(args.after, () =>
        searchFollowedFeed(currentUser.id, {
          isAdministrator: isAdminUser(currentUser),
          limit: clampToolLimit(args.limit, LIST_PAGE_LIMIT.default, LIST_PAGE_LIMIT.max),
          after: args.after,
        }),
      )
      if (!page) return INVALID_CURSOR_RESULT
      const posts = page.results.filter(item => item.item_type === 'post')
      const threads = await resolveReadableThreads(
        currentUser,
        posts.map(item => item.entity_id),
      )
      const hidden = new Set(posts.filter((_, index) => !threads[index]))
      const results = await Promise.all(
        page.results.flatMap(item => (hidden.has(item) ? [] : [toFeedItem(item)])),
      )
      return { success: true, results, page_info: page.page_info }
    },
}

export default tool

async function toFeedItem(item: Awaited<ReturnType<typeof searchFollowedFeed>>['results'][number]) {
  const [entry, listName] = await Promise.all([toMcpListItem(item), sanitizeTitle(item.list_name)])
  return { ...entry, list_name: listName, path: item.path }
}
