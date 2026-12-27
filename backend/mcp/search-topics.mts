import type { MergedToolSource } from './create-merged-tool.mts'
import { getPaginationLimits } from '@services/pagination'
import { VALID_TOPIC_TYPES } from '@modules/pagination/filters'
import type { BasicUser } from '@services/users/types'
import { getTopicIds } from '@services/topics/search/get-ids'
import {
  assertLinkCountQueryStandsAlone,
  prepareTopicsSearchParams,
  resolveTopicsSearchParams,
} from '@services/search-params'
import {
  EMPTY_PAGE_INFO,
  findPageOrNull,
  INVALID_CURSOR_RESULT,
  type InvalidCursorResult,
  pagedSearchQuery,
  pagedSearchSchemaProperties,
  type PagedSearchArgs,
  type SearchPageInfo,
} from './paged-search.mts'
import { objectSchema, outcomeSchema } from '@vouchington/mcp-server/schema'
import { sanitizeTitle } from '@vouchington/mcp-server/untrusted'
import { componentSchema } from './route-response-schema.mts'

type ToolArgs = PagedSearchArgs & {
  rss_feed?: boolean
  slugs?: string[]
  sort?: 'new' | 'best' | 'relevance' | 'link_count'
  spending_category?: boolean
  topic_types?: Array<(typeof VALID_TOPIC_TYPES)[number]>
}

type ToolResult =
  | {
      success: true
      topics: Array<{
        id: string
        name: string
        slug: string
      }>
      page_info: SearchPageInfo
    }
  | InvalidCursorResult

// The REST twin documents no response body for this route, so the tool owns the schema. `page_info`
// is the generated PageInfo component, the same one GET /api/v1/posts documents. A malformed or
// foreign cursor is the one failure variant.
const OUTPUT_SCHEMA = outcomeSchema('success', {
  topics: {
    type: 'array',
    items: objectSchema({
      id: { type: 'string' },
      name: { type: 'string' },
      slug: { type: 'string' },
    }),
  },
  page_info: componentSchema('PageInfo'),
})

const tool: MergedToolSource<ToolArgs, ToolResult> = {
  schema: {
    description:
      'Search topics by name or slug, meaning, or similar-item signals; combine text and meaning for hybrid search. sort=link_count ranks enabled programs by positive all-time active-link counts. Counts and newly enabled programs appear after a scheduled refresh; eligibility is checked live. This sort accepts only limit and after; all other filters are rejected.',
    parameters: {
      type: 'object',
      properties: {
        ...pagedSearchSchemaProperties(
          'Keyword search. Same as GET /api/v1/topics q: matches topic names and slugs, and #hashtags.',
        ),
        rss_feed: { type: 'boolean' },
        slugs: { type: 'array', items: { type: 'string' } },
        sort: { type: 'string', enum: ['new', 'best', 'relevance', 'link_count'] },
        spending_category: { type: 'boolean' },
        topic_types: { type: 'array', items: { type: 'string', enum: [...VALID_TOPIC_TYPES] } },
      },
      required: [],
    },
  },
  meta: {
    audience: 'user',
    title: 'Search Topics',
    requiredScopes: ['topics:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/topics' }],
    outputSchema: OUTPUT_SCHEMA,
  },
  function:
    (_currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      const query = {
        ...pagedSearchQuery(args),
        rss_feed: args.rss_feed,
        slugs: args.slugs,
        sort: args.sort,
        spending_category: args.spending_category,
        topic_types: args.topic_types,
      }
      assertLinkCountQueryStandsAlone(query)
      const page = await findPageOrNull(args.after, async () => {
        const prepared = prepareTopicsSearchParams(query, getPaginationLimits(25))
        const { shouldReturnEmpty, searchOptions } = await resolveTopicsSearchParams(prepared)
        if (shouldReturnEmpty) return { results: [], page_info: EMPTY_PAGE_INFO }

        return getTopicIds({ ...searchOptions, omitLimit: false })
      })
      if (!page) return INVALID_CURSOR_RESULT
      const { results, page_info } = page

      return {
        success: true,
        topics: await Promise.all(
          results.map(async result => ({
            id: result.id,
            name: await sanitizeTitle(result.name),
            slug: result.slug,
          })),
        ),
        page_info,
      }
    },
}

export default tool
