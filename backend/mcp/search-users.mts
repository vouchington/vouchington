import type { MergedToolSource } from './create-merged-tool.mts'
import { searchUsers } from '@services/users'
import type { BasicUser } from '@services/users/types'
import { pageInputProperties } from './mcp-read-output.mts'
import {
  toMcpUser,
  USER_PAGE_LIMIT,
  usersPageProperties,
  type McpUsersPage,
} from './mcp-user-output.mts'
import { findPageOrNull, INVALID_CURSOR_RESULT, type InvalidCursorResult } from './paged-search.mts'
import { outcomeSchema } from '@vouchington/mcp-server/schema'
import { clampToolLimit } from './search-system.mts'

type ToolArgs = {
  q: string
  limit?: number
  after?: string
}

type ToolResult = McpUsersPage | InvalidCursorResult

const { default: defaultLimit, max } = USER_PAGE_LIMIT

const tool: MergedToolSource<ToolArgs, ToolResult> = {
  schema: {
    description:
      'Search public user profiles by username prefix, case-insensitive and A to Z. Results match read_users (option details), never an administrator view. A blank query gives no results; malformed cursors or cursors for another q return Invalid cursor.',
    parameters: {
      type: 'object',
      properties: {
        q: { type: 'string' },
        ...pageInputProperties('Users', USER_PAGE_LIMIT),
      },
      required: ['q'],
    },
  },
  meta: {
    audience: 'user',
    title: 'Search Users',
    requiredScopes: ['users:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/users' }],
    outputSchema: outcomeSchema('success', usersPageProperties()),
  },
  function:
    (_currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      const page = await findPageOrNull(args.after, () =>
        searchUsers(args.q, {
          limit: clampToolLimit(args.limit, defaultLimit, max),
          after: args.after,
        }),
      )
      if (!page) return INVALID_CURSOR_RESULT
      return {
        success: true,
        results: await Promise.all(page.results.map(toMcpUser)),
        page_info: page.page_info,
      }
    },
}

export default tool
