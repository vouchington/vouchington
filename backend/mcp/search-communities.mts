import { searchParamsMaxValues } from '@services/search-params/config'
import type { MergedToolSource } from './create-merged-tool.mts'
import { topicReferenceSchema } from './entity-reference-schema.mts'
import { resolvedTopicFilters } from '@services/entity-references/resolve-topic'
import { validateTopicSearchTerms } from '@services/search-params'
import {
  COMMUNITY_SORT_MODES,
  resolveCommunityHashtagQuery,
  searchCommunities,
} from '@services/communities'
import type { BasicUser } from '@services/users/types'
import {
  COMMUNITY_PAGE_LIMIT,
  communityPageInfoSchema,
  communityPageInputProperties,
  mcpCommunityEntryProperties,
  toMcpCommunityEntries,
  type McpCommunityEntry,
} from './mcp-community-output.mts'
import {
  EMPTY_PAGE_INFO,
  findPageOrNull,
  INVALID_CURSOR_RESULT,
  type InvalidCursorResult,
  type SearchPageInfo,
} from './paged-search.mts'
import { objectSchema, outcomeSchema } from '@vouchington/mcp-server/schema'
import { clampToolLimit } from './search-system.mts'

// The sorts GET /api/v1/communities accepts.

type ToolArgs = {
  q?: string
  sort?: (typeof COMMUNITY_SORT_MODES)[number]
  limit?: number
  after?: string
  feed_category?: 'posts' | 'news' | 'news_sources' | 'news_topics'
  has_list_items?: boolean
  has_list_type?: boolean
  list_type?: 'follow' | 'mute'
  topic?: string[]
}

type ToolResult =
  | { success: true; results: McpCommunityEntry[]; page_info: SearchPageInfo }
  | InvalidCursorResult

const { default: defaultLimit, max } = COMMUNITY_PAGE_LIMIT

const tool: MergedToolSource<ToolArgs, ToolResult> = {
  schema: {
    description:
      'Search public communities as a signed-out reader sees them; private communities never appear. q matches names, descriptions and #hashtags. Sort by name (default), members, virtual_subscriptions or trending (most activity over the last 30 days, among the 1000 most active).',
    parameters: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Keyword search. Same as GET /api/v1/communities q.' },
        sort: {
          type: 'string',
          enum: [...COMMUNITY_SORT_MODES],
          description:
            'Sort order: name (A to Z, the default), members (most members first), virtual_subscriptions (most follows first), trending (most activity over the last 30 days first)',
        },
        ...communityPageInputProperties('Communities'),
        feed_category: { type: 'string', enum: ['posts', 'news', 'news_sources', 'news_topics'] },
        has_list_items: { type: 'boolean' },
        has_list_type: { type: 'boolean' },
        list_type: { type: 'string', enum: ['follow', 'mute'] },
        topic: {
          type: 'array',
          maxItems: searchParamsMaxValues.max_topic_search_terms,
          items: topicReferenceSchema,
          description:
            'All selected topics must match. At most five topic and hashtag terms combined.',
        },
      },
      required: [],
    },
  },
  meta: {
    audience: 'user',
    title: 'Search Communities',
    requiredScopes: ['communities:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/communities' }],
    outputSchema: outcomeSchema('success', {
      results: { type: 'array', items: objectSchema(mcpCommunityEntryProperties()) },
      page_info: communityPageInfoSchema(),
    }),
  },
  function:
    (_currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      validateTopicSearchTerms(args, ['topic'], true)
      const topics = await resolvedTopicFilters({ topics: args.topic })
      if (args.topic && !topics) {
        return { success: true, results: [], page_info: EMPTY_PAGE_INFO }
      }
      const hashtags = await resolveCommunityHashtagQuery(args.q)
      const page = await findPageOrNull(args.after, () =>
        searchCommunities({
          currentUser: null,
          search: hashtags.search,
          topicIds:
            hashtags.topicIds.length > 0 || (args.topic?.length ?? 0) > 0
              ? [...new Set([...hashtags.topicIds, ...(topics?.topics ?? [])])]
              : undefined,
          feedCategory: args.feed_category,
          hasListItems: args.has_list_items || undefined,
          hasListType: args.has_list_type || undefined,
          listType: args.list_type,
          hashtagHasNoMatches: hashtags.hashtagHasNoMatches,
          sort: args.sort ?? 'name',
          limit: clampToolLimit(args.limit, defaultLimit, max),
          after: args.after,
        }),
      )
      if (!page) return INVALID_CURSOR_RESULT
      return {
        success: true,
        results: await toMcpCommunityEntries(
          page.results.map(community => ({
            community,
            owner: page.users[community.created_by_id] ?? null,
            metrics: page.community_metrics[community.id],
          })),
        ),
        page_info: page.page_info,
      }
    },
}

export default tool
