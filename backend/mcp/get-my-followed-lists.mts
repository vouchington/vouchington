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
      'Followed public lists and unavailable_list_ids to unfollow. Page both with one cursor.',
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
