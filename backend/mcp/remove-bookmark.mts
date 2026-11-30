import type { MergedToolSource } from './create-merged-tool.mts'
import type { BasicUser } from '@services/users/types'
import { deleteBookmarkAction } from '@services/entity-relation-actions'
import { BOOKMARK_TOOL_PARAMETERS, type BookmarkToolArgs } from './bookmark-tool-support.mts'
import { successSchema } from '@vouchington/mcp-server/schema'
import { requirePrivateToolUser } from './private-user.mts'

const tool: MergedToolSource<BookmarkToolArgs, { success: true }> = {
  schema: {
    description: 'Remove one bookmark. Missing relations stay unset.',
    parameters: BOOKMARK_TOOL_PARAMETERS,
  },
  meta: {
    audience: 'user',
    title: 'Remove Bookmark',
    plan: 'plus',
    requiredScopes: ['bookmarks:read', 'bookmarks:write'],
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    api: [{ method: 'DELETE', path: '/api/v1/bookmarks/:entityType/:entityId/:predicate' }],
    outputSchema: successSchema({}),
  },
  function: (currentUser: BasicUser) => async (args: BookmarkToolArgs) => {
    await deleteBookmarkAction(await requirePrivateToolUser(currentUser), {
      entityType: args.entity_type,
      entityId: args.entity_id,
      predicate: args.predicate,
    })
    return { success: true }
  },
}

export default tool
