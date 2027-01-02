import { resolvePastedUrl } from '@services/search-params/pasted-url'
import {
  getStoriesCached,
  getStoryPreviewsCached,
  getNewsListingSidecars,
} from '@services/stories/news-caches'
import { clampAnonLimit, getPaginationLimits } from '@services/pagination'
import { isAdminUser } from '@services/users'
import app from '../../app.mts'
import { setPublicCacheHeaders } from '../../cache-headers.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'
import { awaitLookups } from '../../public-stream-helpers.mts'
import { searchRssFeedItems, proxyThumbnailUrls } from '@services/rss-feed-items'
import { rssFeedItemResponse } from '@services/rss-feed-items/item-response'
import { renderRssFeedItemContentHtml } from '@services/markdown/rss-feed-items'
import { searchRssFeedItemsCached } from '@services/entity-fetch/search-caches'
import {
  getPostByAnyCachedBatch,
  getPostMetricsByAnyCachedBatch,
  getRssFeedItemElectionByIdCachedBatch,
} from '@services/entity-fetch'
import { getBookmarkMapsForEntityGroups } from '@services/bookmarks/get'
import { labelAndMaskPosts } from '@services/content-provenance'
import { getRssFeedItemElectionVotesByUser } from '@services/elections-votes/rss-feed-item'
import { electionVotesMapToRecord } from '@modules/utils/collections'
import { indexById } from '@modules/utils'
import {
  parseRssFeedItemsSearchParams,
  prepareRssFeedItemsSearchParams,
  resolveRssFeedItemsSearchParams,
  toSignedOutSearchQuery,
} from '@services/search-params'
import { getPostIdsByUrlIds } from '@services/posts/search/get-posts-by-url-ids'

import {
  getStoriesByIdBatch,
  getStoryPreviews,
  getVisiblePostStoryIdsByStoryIds,
} from '@services/stories'
import { apiQuery } from '../../api-query-contract.mts'
import { hydrateNewsItems } from '@services/stories/news-item-hydration'

app.route('/api/v1/rss-feed-items').get(async (ctx: Context) => {
  ctx.set('Cache-Control', 'private, no-store')
  apiQuery('GET:/api/v1/rss-feed-items', parseRssFeedItemsSearchParams)
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/rss-feed-items')
  const query = currentUser ? ctx.query : toSignedOutSearchQuery(ctx.query)
  const preparedSearchParams = prepareRssFeedItemsSearchParams(query, getPaginationLimits(10))
  validateRequestContract(ctx, 'GET:/api/v1/rss-feed-items', {
    query: preparedSearchParams.validationQuery,
  })
  if (!currentUser) setPublicCacheHeaders(ctx)
  const parsedSearchParams = await resolveRssFeedItemsSearchParams(preparedSearchParams, {
    anonymous: !currentUser,
  })
  const { shouldReturnEmpty, searchOptions: parsed } = parsedSearchParams
  const pasted = await resolvePastedUrl(query.q, parsed)
  const searchOptions = { ...parsed, ...pasted }
  if (!currentUser) searchOptions.limit = clampAnonLimit(searchOptions.limit)

  if (pasted === null || shouldReturnEmpty) {
    const output: Record<string, unknown> = {
      results: [],
      stories: {},
      story_member_pages: {},
      story_post_ids: {},
      page_info: {
        has_next_page: false,
        end_cursor: null,
        start_cursor: null,
      },
      rss_feed_items: {},
      rss_feed_item_elections: {},
      rss_feed_item_content_html: {},
      rss_feed_item_thumbnail_url: {},
      rss_feed_item_embeds: {},
      rss_feed_item_hacker_news_references: {},
    }

    ctx.setType('json')
    await ctx.pipeline(streamJsonObject(output))
    return
  }

  const searchResult = currentUser
    ? await searchRssFeedItems({
        ...searchOptions,
        currentUserId: currentUser.id,
        isAdministrator: isAdminUser(currentUser),
      })
    : await searchRssFeedItemsCached(searchOptions)
  const itemIds = searchResult.results.map(result => result.id)
  const storyIds = [
    ...new Set(searchResult.results.flatMap(r => (r.story_id ? [r.story_id as string] : []))),
  ]
  // Each lookup starts once its inputs are ready, and only its dependents wait for it.
  const storyMemberPagesPromise =
    storyIds.length === 0
      ? Promise.resolve({})
      : !currentUser
        ? getStoryPreviewsCached(searchResult.results)
        : getStoryPreviews(currentUser, searchResult.results)
  const storyPostIdsPromise = getVisiblePostStoryIdsByStoryIds(currentUser, storyIds)
  const { items: itemsPromise, itemIds: itemIdsPromise } = hydrateNewsItems(
    itemIds,
    storyMemberPagesPromise,
  )
  const electionsPromise = itemIdsPromise
    .then(ids => getRssFeedItemElectionByIdCachedBatch(ids))
    .then(indexById)

  const output: Record<string, unknown> = {
    results: searchResult.results,
    page_info: searchResult.page_info,
    rss_feed_items: itemsPromise.then(items =>
      indexById(items.map(item => (item == null ? item : rssFeedItemResponse(item)))),
    ),
    rss_feed_item_elections: electionsPromise,
    rss_feed_item_content_html: itemsPromise.then(items =>
      renderRssFeedItemContentHtml(
        items.filter((item): item is NonNullable<typeof item> => item != null),
      ),
    ),
    rss_feed_item_thumbnail_url: itemsPromise.then(items =>
      proxyThumbnailUrls(items.filter((item): item is NonNullable<typeof item> => item != null)),
    ),
    ...getNewsListingSidecars(currentUser, itemsPromise, !currentUser),
    stories:
      storyIds.length > 0
        ? (!currentUser ? getStoriesCached({ storyIds }) : getStoriesByIdBatch(storyIds)).then(
            indexById,
          )
        : {},
    story_member_pages: storyMemberPagesPromise,
    story_post_ids: storyPostIdsPromise,
  }

  if (currentUser) {
    const bookmarkGroupsPromise = itemsPromise.then(async items => {
      const bookmarkItemIds = items.flatMap(item => (item != null ? [item.id] : []))
      const feedIds = [...new Set(items.flatMap(item => (item != null ? [item.rss_feed.id] : [])))]
      return {
        itemIds: bookmarkItemIds,
        feedIds,
        maps: await getBookmarkMapsForEntityGroups(currentUser, [
          { entityTypeName: 'rss_feed_item', entities: bookmarkItemIds },
          { entityTypeName: 'rss_feed', entities: feedIds },
        ]),
      }
    })

    const relatedByUrlIdPromise = itemsPromise.then(
      async (items): Promise<Record<string, string[]>> => {
        const urlIds = [...new Set(items.flatMap(item => (item?.url?.id ? [item.url.id] : [])))]
        return urlIds.length === 0 ? {} : getPostIdsByUrlIds(currentUser, urlIds)
      },
    )
    const postIdsPromise = Promise.all([relatedByUrlIdPromise, storyPostIdsPromise]).then(
      ([relatedByUrlId, storyPostIds]) => [
        ...new Set([...Object.values(relatedByUrlId).flat(), ...Object.values(storyPostIds)]),
      ],
    )

    output.related_posts_by_url_id = relatedByUrlIdPromise
    output.posts = postIdsPromise.then(postIds =>
      postIds.length > 0
        ? getPostByAnyCachedBatch(postIds)
            .then(posts => labelAndMaskPosts(posts, currentUser))
            .then(indexById)
        : {},
    )
    output.posts_metrics = postIdsPromise.then(postIds =>
      postIds.length > 0 ? getPostMetricsByAnyCachedBatch(postIds).then(indexById) : {},
    )

    output.bookmarks = bookmarkGroupsPromise.then(
      ({ itemIds: bookmarkItemIds, maps: [bookmarks] }) =>
        bookmarkItemIds.length > 0 ? bookmarks : {},
    )

    output.election_votes = itemsPromise.then(async items => {
      const votableItemIds = items.flatMap(item => (item != null ? [item.id] : []))
      if (votableItemIds.length === 0) return {}

      const votes = await getRssFeedItemElectionVotesByUser(currentUser.id, votableItemIds)
      const votesMap = new Map(votes.map(vote => [vote.entity_id, vote]))
      return electionVotesMapToRecord(votesMap)
    })

    output.rss_feed_bookmarks = bookmarkGroupsPromise.then(({ feedIds, maps: [, bookmarks] }) =>
      feedIds.length > 0 && Object.keys(bookmarks).length > 0 ? bookmarks : {},
    )
  } else {
    await awaitLookups(output, storyMemberPagesPromise, storyPostIdsPromise)
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
})
