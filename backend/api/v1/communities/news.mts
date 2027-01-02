import { loadCommunityForRead } from './community-read-helpers.mts'
import { clampAnonLimit } from '@services/pagination'
import {
  getCommunityNewsIdsCached,
  getStoriesCached,
  getStoryPreviewsCached,
  getNewsListingSidecars,
} from '@services/stories/news-caches'
import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import app from '../../app.mts'
import { setPublicCacheHeaders } from '../../cache-headers.mts'
import { hydrateNewsItems } from '@services/stories/news-item-hydration'
import { apiQuery } from '../../api-query-contract.mts'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'
import { getRssFeedItemFeedIds } from '@services/feeds'
import createHttpError from 'http-errors'
import {
  getPostByAnyCachedBatch,
  getUserPublicByAnyCachedBatch,
  getPostMetricsByAnyCachedBatch,
  getRssFeedItemElectionByIdCachedBatch,
} from '@services/entity-fetch'
import { loadNewsRelatedPosts } from '@services/stories/news-related-posts'
import { labelAndMaskPosts } from '@services/content-provenance'
import { getBookmarksForEntityGroups } from '@services/bookmarks/get'
import { getRssFeedItemElectionVotesByUser } from '@services/elections-votes/rss-feed-item'
import { electionVotesMapToRecord } from '@modules/utils/collections'
import {
  getStoriesByIdBatch,
  getStoryPreviews,
  getVisiblePostStoryIdsByStoryIds,
} from '@services/stories'
import { indexById } from '@modules/utils'
import { rssFeedItemResponse } from '@services/rss-feed-items/item-response'
import { proxyThumbnailUrls } from '@services/rss-feed-items'
import { resolveHashtagTopicSearch } from '@services/search-params'
import { renderRssFeedItemContentHtml } from '@services/markdown/rss-feed-items'
import { parseBooleanish } from '@ts-shared/utils/query'
import {
  VALID_COMMUNITY_NEWS_FEED_TYPES,
  isCatalogValue,
  type CommunityNewsFeedType,
} from '@ts-shared/feed-capabilities'
import {
  communityNewsParser,
  communityNewsQuery,
  communityNewsQueryInput,
} from './query-contracts-helpers.mts'

app.route('/api/v1/communities/:idOrSlug/news').get(async (ctx: Context) => {
  ctx.set('Cache-Control', 'private, no-store')
  apiQuery('GET:/api/v1/communities/:idOrSlug/news', communityNewsParser, communityNewsQuery)
  const currentUser = await getOptionalAuthAndRateLimit(
    ctx,
    'GET:/api/v1/communities/:idOrSlug/news',
  )
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { community } = await loadCommunityForRead(ctx, currentUser, idOrSlug)
  const cachePublicNews = !currentUser && community.visibility === 'public'
  if (cachePublicNews) setPublicCacheHeaders(ctx)
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/news', {
    path: ctx.params,
  })

  const paginationOptions = parseRuntimePagination(communityNewsParser, ctx.query)
  const has_related_posts =
    ctx.query.has_related_posts === 'true'
      ? true
      : ctx.query.has_related_posts === 'false'
        ? false
        : undefined
  const feedType = parseCommunityNewsFeedType(ctx.query.feed_type)
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/news', {
    query: communityNewsQueryInput(
      ctx.query,
      paginationOptions.limit,
      paginationOptions.time_range,
      has_related_posts,
      feedType,
    ),
  })
  const hashtagSearchOptions = await resolveHashtagTopicSearch(ctx.query.q, {
    anonymous: !currentUser,
  })

  const options = {
    ...paginationOptions,
    limit: cachePublicNews ? clampAnonLimit(paginationOptions.limit) : paginationOptions.limit,
    feed_type: feedType,
    community_id: community.id,
    text_search_query: hashtagSearchOptions.textSearchQuery,
    hashtag_topic_ids: hashtagSearchOptions.topicIds,
    hashtag_alias_ids: hashtagSearchOptions.filters.flatMap(filter =>
      filter.kind === 'exact_alias' ? [filter.aliasId] : [],
    ),
    has_unknown_hashtag: hashtagSearchOptions.hasUnknown,
    ...(has_related_posts !== undefined && { has_related_posts }),
    ...(currentUser && ctx.query.read !== undefined && { read: parseBooleanish(ctx.query.read) }),
  }
  const result = cachePublicNews
    ? await getCommunityNewsIdsCached(options)
    : await getRssFeedItemFeedIds(currentUser, options)
  const rssFeedItemIds = result.results.map(r => r.entity_id)
  const sharedByUserIds = [
    ...new Set(result.results.flatMap(r => (r.shared_by_id ? [r.shared_by_id] : []))),
  ]
  const storyIds = [
    ...new Set(result.results.flatMap(r => (r.story_id !== null ? [r.story_id] : []))),
  ]
  // Each lookup starts once its inputs are ready and streams as it settles.
  const storiesPromise = cachePublicNews
    ? getStoriesCached({ storyIds })
    : getStoriesByIdBatch(storyIds)
  const storyMemberPages = cachePublicNews
    ? getStoryPreviewsCached(result.results)
    : getStoryPreviews(currentUser, result.results)
  const storyPostIds = getVisiblePostStoryIdsByStoryIds(currentUser, storyIds)
  const { items: itemsPromise, itemIds: itemIdsPromise } = hydrateNewsItems(
    rssFeedItemIds,
    storyMemberPages,
  )
  const usersPromise = getUserPublicByAnyCachedBatch(sharedByUserIds)
  const relatedPostsPromise = loadNewsRelatedPosts(currentUser, itemsPromise, storyPostIds)

  const output: Record<string, unknown> = {
    rss_feed_item_content_html: itemsPromise.then(renderRssFeedItemContentHtml),
    results: result.results,
    page_info: result.page_info,
    stories: storiesPromise.then(indexById),
    story_member_pages: storyMemberPages,
    story_post_ids: relatedPostsPromise.then(r => r.story_post_ids),
    rss_feed_items: itemsPromise.then(items =>
      indexById(items.map(item => (item == null ? item : rssFeedItemResponse(item)))),
    ),
    rss_feed_item_thumbnail_url: itemsPromise.then(items =>
      proxyThumbnailUrls(items.filter((item): item is NonNullable<typeof item> => item != null)),
    ),
    ...getNewsListingSidecars(currentUser, itemsPromise, cachePublicNews),
    users: usersPromise.then(users => indexById(users.filter(Boolean))),
    rss_feed_item_elections: itemIdsPromise
      .then(itemIds => getRssFeedItemElectionByIdCachedBatch(itemIds))
      .then(indexById),
    related_posts_by_url_id: relatedPostsPromise.then(r => r.related_posts_by_url_id),
    posts: relatedPostsPromise.then(r =>
      r.anonymousPosts
        ? labelAndMaskPosts(r.anonymousPosts, currentUser).then(indexById)
        : r.postIds.length > 0
          ? getPostByAnyCachedBatch(r.postIds)
              .then(posts => labelAndMaskPosts(posts, currentUser))
              .then(indexById)
          : {},
    ),
    posts_metrics: relatedPostsPromise.then(r =>
      r.postIds.length > 0 ? getPostMetricsByAnyCachedBatch(r.postIds).then(indexById) : {},
    ),
  }

  if (currentUser) {
    output.bookmarks = itemsPromise.then(async items => {
      const itemIds = items.flatMap(item => (item != null ? [item.id] : []))
      if (itemIds.length === 0) return undefined
      const bookmarks = await getBookmarksForEntityGroups(currentUser, [
        { entityTypeName: 'rss_feed_item', entities: itemIds },
      ])
      return Object.keys(bookmarks).length > 0 ? bookmarks : undefined
    })

    output.election_votes = itemsPromise.then(async items => {
      const itemIds = items.flatMap(item => (item != null ? [item.id] : []))
      if (itemIds.length === 0) return undefined
      const votes = await getRssFeedItemElectionVotesByUser(currentUser.id, itemIds)
      const votesMap = new Map(votes.map(vote => [vote.entity_id, vote]))
      const election_votes = electionVotesMapToRecord(votesMap)
      return Object.keys(election_votes).length > 0 ? election_votes : undefined
    })
  }

  if (cachePublicNews) {
    // A failure after streaming starts cuts off a response already marked public, so these fail
    // before the headers are sent. The other lookups need handlers in case one of these rejects.
    void Promise.allSettled(Object.values(output))
    await Promise.all([storiesPromise, storyMemberPages, storyPostIds])
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
})

function parseCommunityNewsFeedType(queryValue: unknown): CommunityNewsFeedType {
  if (queryValue === undefined) return 'any'
  if (isCatalogValue(VALID_COMMUNITY_NEWS_FEED_TYPES, queryValue)) {
    return queryValue
  }
  throw createHttpError(
    422,
    `Invalid feed_type. Must be one of: ${VALID_COMMUNITY_NEWS_FEED_TYPES.join(', ')}`,
  )
}
