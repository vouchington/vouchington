import type { MergedToolSource } from './create-merged-tool.mts'
import { communityReferenceSchema } from './entity-reference-schema.mts'
import { getCommunityMetrics } from '@services/communities'
import type { BasicUser } from '@services/users/types'
import {
  COMMUNITY_NOT_FOUND,
  loadPublicCommunity,
  mcpCommunityEntryProperties,
  toMcpCommunityEntries,
  type McpCommunityEntry,
} from './mcp-community-output.mts'
import { outcomeSchema } from '@vouchington/mcp-server/schema'

type ToolArgs = {
  community_id: string
}

type ToolResult = ({ success: true } & McpCommunityEntry) | typeof COMMUNITY_NOT_FOUND

const tool: MergedToolSource<ToolArgs, ToolResult> = {
  schema: {
    description:
      'Get a public community by UUID or slug, including its rules, owner and public counts. Private, deleted and unknown communities all return Community not found, even for members or owners. Use read_community (options pinned_posts, members, list_items) and read_posts (option search with community_id) for its contents.',
    parameters: {
      type: 'object',
      properties: {
        community_id: communityReferenceSchema,
      },
      required: ['community_id'],
    },
  },
  meta: {
    audience: 'user',
    title: 'Get Community',
    requiredScopes: ['communities:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/communities/:idOrSlug' }],
    outputSchema: outcomeSchema('success', mcpCommunityEntryProperties()),
  },
  function:
    (_currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      const community = await loadPublicCommunity(args.community_id)
      if (!community) return COMMUNITY_NOT_FOUND
      const metrics = await getCommunityMetrics(community.id)
      const [entry] = await toMcpCommunityEntries([{ community, owner: community.owner, metrics }])
      return { success: true, ...entry! }
    },
}

export default tool
