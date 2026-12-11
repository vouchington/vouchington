import { validateTopicSearchTerms } from '@services/search-params'
import type { MergedToolSource } from './create-merged-tool.mts'
import { getRssFeedItemFeedIds, VALID_RSS_FEED_ITEM_FEED_TYPES } from '@services/feeds'
import type { BasicUser } from '@services/users/types'
import { requirePrivateToolUser } from './private-user.mts'
import { pageInfoSchema } from './mcp-read-output.mts'
import { findPageOrNull, INVALID_CURSOR_RESULT } from './paged-search.mts'
import { outcomeSchema } from '@vouchington/mcp-server/schema'
import { clampToolLimit } from './search-system.mts'
import {
  commonProperties,
  feedItemSchema,
  getCommunityId,
  hashtagOptions,
  toMcpRssFeedItemFeedItems,
  MAX_LIMIT,
  type FeedResult,
  type ItemArgs,
} from './personal-feed-support.mts'

const getRssFeedItemFeedTool: MergedToolSource<ItemArgs, FeedResult> = {
  schema: {
    description:
      'Page RSS items delivered to your own feed. Results identify each item for read_rss_feed_item (option details); the domain feed service applies the REST follow, community and content policy. Returns at most 100 per page. While page_info.has_next_page is true, pass page_info.end_cursor as after on the next request, even if the current page is empty.',
    parameters: {
      type: 'object',
      properties: {
        ...commonProperties,
        has_hacker_news_references: {
          type: 'boolean',
          description:
            'Filter by neutral Hacker News references, ignored while references are hidden.',
        },
        feed_type: { type: 'string', enum: [...VALID_RSS_FEED_ITEM_FEED_TYPES] },
        min_score_follow_rss_feeds: { type: 'number' },
        has_related_posts: { type: 'boolean' },
        media_types: {
          type: 'array',
          items: { type: 'string', enum: ['article', 'audio', 'video'] },
        },
        media_type: {
          type: 'array',
          items: { type: 'string', enum: ['article', 'audio', 'video'] },
        },
      },
      required: ['feed_type'],
    },
  },
  meta: {
    audience: 'user',
    title: 'Get RSS Feed Item Feed',
    plan: 'free',
    requiredScopes: ['feeds:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/feeds/rss_feed_items/:feed_type' }],
    outputSchema: outcomeSchema('success', {
      results: { type: 'array', items: feedItemSchema('ViewRssFeedItem') },
      page_info: pageInfoSchema(),
    }),
  },
  function:
    (currentUser: BasicUser) =>
    async (args: ItemArgs): Promise<FeedResult> => {
      const viewer = await requirePrivateToolUser(currentUser)
      validateTopicSearchTerms(args, [], true)
      const page = await findPageOrNull(args.after, async () => {
        const hashtag = await hashtagOptions(args.q)
        const result = await getRssFeedItemFeedIds(viewer, {
          ...hashtag,
          text_search_query: hashtag.text_search_query ?? args.text_search_query,
          community_id: await getCommunityId(viewer, args.feed_type, args.community),
          feed_type: args.feed_type,
          time_range: args.time_range,
          min_score_follow_rss_feeds: args.min_score_follow_rss_feeds,
          min_score_follow_topics: args.min_score_follow_topics,
          has_hacker_news_references: args.has_hacker_news_references,
          has_related_posts: args.has_related_posts,
          media_types: args.media_types ?? args.media_type,
          limit: clampToolLimit(args.limit, 25, MAX_LIMIT),
          after: args.after,
        })
        return {
          results: await toMcpRssFeedItemFeedItems(result.results),
          page_info: result.page_info,
        }
      })
      if (!page) return INVALID_CURSOR_RESULT
      return { success: true, ...page }
    },
}

export default getRssFeedItemFeedTool
