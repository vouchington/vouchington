import { validateTopicSearchTerms } from '@services/search-params'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { getRssFeedItemHackerNewsSummaries } from '@services/urls/hacker-news-sidecars'
import { indexById } from '@modules/utils'
import { rssItemResponse } from '@voucha/api/rss-response'
import { getRssFeedItemEmbedsByItems, proxyThumbnailUrls } from '@services/rss-feed-items'
import { electionVotesMapToRecord } from '@modules/utils/collections'
import { getBookmarkMapsForEntityGroups } from '@services/bookmarks/get'
import { getRssFeedItemElectionVotesByUser } from '@services/elections-votes/rss-feed-item'
import {
  getPostByAnyCachedBatch,
  getUserPublicByAnyCachedBatch,
  getPostMetricsByAnyCachedBatch,
  getRssFeedItemByIdCachedBatch,
  getRssFeedItemElectionByIdCachedBatch,
} from '@services/entity-fetch'
import { getRssFeedItemFeedIds } from '@services/feeds'
import { VALID_RSS_FEED_ITEM_FEED_TYPES, type RssFeedItemFeedType } from '@services/feeds/types'
import { labelAndMaskPosts } from '@services/content-provenance'
import { getPostIdsByUrlIds } from '@services/posts/search/get-posts-by-url-ids'
import {
  getFeedStoryExpansions,
  getStoryPreviews,
  getVisiblePostStoryIdsByStoryIds,
  getStoriesByIdBatch,
} from '@services/stories'
import { isAdminUser } from '@services/users'
import { parseBooleanish, parseNumberParams } from '@ts-shared/utils/query'
import { getRssFeedPageContent } from '@services/markdown/rss-feed-items'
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

  // Use streaming pattern: pass promises directly to allow independent streaming
  const itemsPromise = getRssFeedItemByIdCachedBatch(allItemIds)
  const usersPromise = getUserPublicByAnyCachedBatch(sharedByUserIds)

  // Look up related discussion posts by URL IDs from RSS feed items
  const relatedPostsPromise = itemsPromise.then(async items => {
    const urlIds = [...new Set(items.flatMap(item => (item?.url?.id ? [item.url.id] : [])))]
    const storyPostIdValues = Object.values(storyPostIds)
    if (urlIds.length === 0) return { related_posts_by_url_id: {}, postIds: storyPostIdValues }
    const related_posts_by_url_id = await getPostIdsByUrlIds(currentUser, urlIds)
    const postIds = [
      ...new Set([...Object.values(related_posts_by_url_id).flat(), ...storyPostIdValues]),
    ]
    return { related_posts_by_url_id, postIds }
  })

  const output: Record<string, unknown> = {
    ...getRssFeedPageContent(itemsPromise, rssFeedItemIds, includeContent),
    results: result.results,
    page_info: result.page_info,
    stories: indexById(storiesArr),
    story_member_pages: storyMemberPages,
    story_expansions: storyExpansions,
    story_post_ids: storyPostIds,
    rss_feed_items: itemsPromise.then(items =>
      indexById(items.map(item => (item == null ? item : rssItemResponse(item)))),
    ),
    rss_feed_item_thumbnail_url: itemsPromise.then(items =>
      proxyThumbnailUrls(items.filter((item): item is NonNullable<typeof item> => item != null)),
    ),
    rss_feed_item_embeds: itemsPromise.then(items =>
      getRssFeedItemEmbedsByItems(
        items.filter((item): item is NonNullable<typeof item> => item != null),
        {},
        isAdminUser(currentUser) ? 'administrator' : 'public',
      ),
    ),
    rss_feed_item_hacker_news_references: itemsPromise.then(items =>
      getRssFeedItemHackerNewsSummaries(items),
    ),
    rss_feed_item_elections: getRssFeedItemElectionByIdCachedBatch(allItemIds).then(indexById),
    users: usersPromise.then(users => indexById(users.filter(Boolean))),
    related_posts_by_url_id: relatedPostsPromise.then(r => r.related_posts_by_url_id),
    posts: relatedPostsPromise.then(r =>
      r.postIds.length > 0
        ? getPostByAnyCachedBatch(r.postIds)
            .then(posts => labelAndMaskPosts(posts, currentUser))
            .then(indexById)
        : {},
    ),
    posts_metrics: relatedPostsPromise.then(r =>
      r.postIds.length > 0 ? getPostMetricsByAnyCachedBatch(r.postIds).then(indexById) : {},
    ),
  }

  const bookmarkGroupsPromise = itemsPromise.then(async items => {
    const itemIds = items.flatMap(item => (item != null ? [item.id] : []))
    const feedIds = [...new Set(items.flatMap(item => (item != null ? [item.rss_feed.id] : [])))]
    return {
      itemIds,
      feedIds,
      maps: await getBookmarkMapsForEntityGroups(currentUser, [
        { entityTypeName: 'rss_feed_item', entities: itemIds },
        { entityTypeName: 'rss_feed', entities: feedIds },
      ]),
    }
  })

  output.bookmarks = bookmarkGroupsPromise.then(({ itemIds, maps: [bookmarks] }) =>
    itemIds.length > 0 && Object.keys(bookmarks).length > 0 ? bookmarks : undefined,
  )

  output.election_votes = itemsPromise.then(async items => {
    const itemIds = items.flatMap(item => (item != null ? [item.id] : []))
    if (itemIds.length === 0) return undefined

    const votes = await getRssFeedItemElectionVotesByUser(currentUser.id, itemIds)
    const votesMap = new Map(votes.map(vote => [vote.entity_id, vote]))
    const election_votes = electionVotesMapToRecord(votesMap)
    return Object.keys(election_votes).length > 0 ? election_votes : undefined
  })

  output.rss_feed_bookmarks = bookmarkGroupsPromise.then(({ feedIds, maps: [, bookmarks] }) =>
    feedIds.length > 0 && Object.keys(bookmarks).length > 0 ? bookmarks : {},
  )

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
})
