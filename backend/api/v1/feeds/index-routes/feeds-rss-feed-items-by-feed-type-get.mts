import { validateTopicSearchTerms } from '@services/search-params'
import { newsFeedResponse } from '../../../news-feed-response.mts'
import { feedBookmarks } from '../../../feed-bookmarks.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { indexById } from '@modules/utils'
import { getUserPublicByAnyCachedBatch } from '@services/entity-fetch'
import { getRssFeedItemFeedIds } from '@services/feeds'
import { VALID_RSS_FEED_ITEM_FEED_TYPES, type RssFeedItemFeedType } from '@services/feeds/types'
import {
  getFeedStoryExpansions,
  getStoryPreviews,
  getVisiblePostStoryIdsByStoryIds,
  getStoriesByIdBatch,
} from '@services/stories'
import { parseBooleanish, parseNumberParams } from '@ts-shared/utils/query'
import app from '../../../app.mts'
import { requireAuth } from '../../../response-helpers.mts'
import { collectNonPrimaryStoryItemIds } from './story-member-item-ids.mts'
import { apiQuery } from '../../../api-query-contract.mts'
import { parseAndValidatePaginatedRequest } from '../../../validate-paginated-query.mts'

import {
  loadOptionalFeedCommunityScope,
  parseHashtagFeedSearchOptions,
  rssFeedItemFeedParser,
  rssFeedItemFeedQuery,
} from './shared.mts'

app.route('/api/v1/feeds/rss_feed_items/:feed_type').get(async (ctx: Context) => {
  ctx.set('Cache-Control', 'private, no-store')
  apiQuery('GET:/api/v1/feeds/rss_feed_items/:feed_type', rssFeedItemFeedQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/feeds/rss_feed_items/:feed_type')

  const feedType = ctx.params.feed_type as RssFeedItemFeedType
  ctx.assert(
    VALID_RSS_FEED_ITEM_FEED_TYPES.includes(feedType),
    404,
    `Invalid feed_type. Must be one of: ${VALID_RSS_FEED_ITEM_FEED_TYPES.join(', ')}`,
  )

  validateTopicSearchTerms(ctx.query, [], true)
  const paginationOptions = parseAndValidatePaginatedRequest(
    ctx,
    'GET:/api/v1/feeds/rss_feed_items/:feed_type',
    rssFeedItemFeedParser,
    { path: true, extraQueryContracts: [rssFeedItemFeedQuery.queryContract] },
  )
  const hashtagSearchOptions = await parseHashtagFeedSearchOptions(ctx.query)

  const communityParam = ctx.query.community as string | undefined
  const communityScope = await loadOptionalFeedCommunityScope(currentUser, feedType, communityParam)
  const has_related_posts =
    ctx.query.has_related_posts === 'true'
      ? true
      : ctx.query.has_related_posts === 'false'
        ? false
        : undefined

  const options = {
    ...paginationOptions,
    ...parseNumberParams(ctx.query, ['min_score_follow_rss_feeds', 'min_score_follow_topics']),
    ...hashtagSearchOptions,
    feed_type: feedType,
    community_id: communityScope?.community.id,
    ...(has_related_posts !== undefined && { has_related_posts }),
    ...(ctx.query.has_hacker_news_references !== undefined && {
      has_hacker_news_references: parseBooleanish(ctx.query.has_hacker_news_references),
    }),
    ...(ctx.query.read !== undefined && { read: parseBooleanish(ctx.query.read) }),
  }

  const result = await getRssFeedItemFeedIds(currentUser, options)
  const includeContent = parseBooleanish(ctx.query.include_content)
  const rssFeedItemIds = result.results.map(r => r.entity_id)
  const storyIds = [
    ...new Set(result.results.flatMap(r => (r.story_id !== null ? [r.story_id] : []))),
  ]
  const [storiesArr, storyMemberPages, storyExpansions, storyPostIds] = await Promise.all([
    getStoriesByIdBatch(storyIds),
    getStoryPreviews(currentUser, result.results),
    getFeedStoryExpansions(currentUser, result.results, options),
    getVisiblePostStoryIdsByStoryIds(currentUser, storyIds),
  ])

  const memberItemIds = collectNonPrimaryStoryItemIds(
    rssFeedItemIds,
    storyMemberPages,
    storyExpansions,
  )
  const allItemIds = [...rssFeedItemIds, ...memberItemIds]
  const sharedByUserIds = [
    ...new Set(result.results.flatMap(r => (r.shared_by_id ? [r.shared_by_id] : []))),
  ]

  const news = newsFeedResponse(
    currentUser,
    rssFeedItemIds,
    includeContent,
    allItemIds,
    storyPostIds,
  )
  const output: Record<string, unknown> = {
    ...news,
    ...feedBookmarks(currentUser, { rss_feed_items: news.rss_feed_items }),
    results: result.results,
    page_info: result.page_info,
    stories: indexById(storiesArr),
    story_member_pages: storyMemberPages,
    story_expansions: storyExpansions,
    story_post_ids: storyPostIds,
    users: getUserPublicByAnyCachedBatch(sharedByUserIds).then(indexById),
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
})
