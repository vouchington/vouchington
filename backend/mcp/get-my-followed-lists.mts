import type { MergedToolSource } from './create-merged-tool.mts'
import { searchFollowedLists } from '@services/lists'
import type { BasicUser } from '@services/users/types'
import { LIST_PAGE_LIMIT, mcpListSchema, toMcpLists, type McpList } from './mcp-list-output.mts'
import { pageInputProperties, pageProperties, type McpPage } from './mcp-read-output.mts'
import { findPageOrNull, INVALID_CURSOR_RESULT, type InvalidCursorResult } from './paged-search.mts'
import { outcomeSchema } from '@vouchington/mcp-server/schema'
import { clampToolLimit } from './search-system.mts'

type ToolArgs = {
  limit?: number
  after?: string
}

type ToolResult = (McpPage<McpList> & { unavailable_list_ids: string[] }) | InvalidCursorResult

const { default: defaultLimit, max } = LIST_PAGE_LIMIT

const tool: MergedToolSource<ToolArgs, ToolResult> = {
  schema: {
    description:
      'List public lists you follow, newest first. Lists that become private or unlisted are hidden until their owner makes them public again.',
    parameters: {
      type: 'object',
      properties: pageInputProperties('Followed lists', LIST_PAGE_LIMIT),
      required: [],
    },
  },
  meta: {
    audience: 'user',
    title: 'Get Followed Lists',
    requiredScopes: ['lists:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/lists/following' }],
    outputSchema: outcomeSchema('success', {
      ...pageProperties(mcpListSchema()),
      unavailable_list_ids: {
        type: 'array',
        items: { type: 'string', format: 'uuid' },
        description:
          'IDs of unavailable lists you can unfollow on this page. They share the results cursor.',
      },
    }),
  },
  function:
    (currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      const page = await findPageOrNull(args.after, () =>
        searchFollowedLists(currentUser.id, {
          limit: clampToolLimit(args.limit, defaultLimit, max),
          after: args.after,
        }),
      )
      if (!page) return INVALID_CURSOR_RESULT
      return {
        success: true,
        unavailable_list_ids: page.unavailable_list_ids,
        results: await toMcpLists(page.results),
        page_info: page.page_info,
      }
    },
}

export default tool
