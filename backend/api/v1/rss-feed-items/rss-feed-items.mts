import { resolvePastedUrl } from '@services/urls/pasted-search'
import {
  getStoriesCached,
  getStoryPreviewsCached,
  getNewsMedia,
} from '@services/stories/news-caches'
import { clampAnonLimit, getPaginationLimits } from '@services/pagination'
import { isAdminUser } from '@services/users'
import app from '../../app.mts'
import { setPublicCacheHeaders } from '../../cache-headers.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'
import { searchRssFeedItems, proxyThumbnailUrls } from '@services/rss-feed-items'
import { proxyRssFeedItemCoverArt } from '@services/rss-feed-items/proxy-cover-art'
import { renderRssFeedItemContentHtml } from '@services/markdown/rss-feed-items'
import { searchRssFeedItemsCached } from '@services/entity-fetch/search-caches'
import {
  getPostByAnyCachedBatch,
  getPostMetricsByAnyCachedBatch,
  getRssFeedItemByIdCachedBatch,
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
  const pasted = parsed.semantic_search_query
    ? undefined
    : await resolvePastedUrl(query.q, parsed.text_search_query)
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
  const [storyMemberPagesMap, storyPostIdsMap] =
    storyIds.length > 0
      ? await Promise.all([
          !currentUser
            ? getStoryPreviewsCached(searchResult.results)
            : getStoryPreviews(currentUser, searchResult.results),
          getVisiblePostStoryIdsByStoryIds(currentUser, storyIds),
        ])
      : [{}, {}]
  const storyMemberItemIds = Object.values(storyMemberPagesMap).flatMap(page => page.item_ids)
  const allItemIds = [...new Set([...itemIds, ...storyMemberItemIds])]

  // Use streaming pattern: pass promises directly to allow independent streaming
  const itemsPromise = getRssFeedItemByIdCachedBatch(allItemIds)
  const electionsPromise = getRssFeedItemElectionByIdCachedBatch(allItemIds).then(indexById)

  const output: Record<string, unknown> = {
    results: searchResult.results,
    page_info: searchResult.page_info,
    rss_feed_items: itemsPromise.then(items =>
      indexById(items.map(item => (item == null ? item : proxyRssFeedItemCoverArt(item)))),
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
    ...getNewsMedia(currentUser, itemsPromise, !currentUser),
    stories:
      storyIds.length > 0
        ? (!currentUser ? getStoriesCached({ storyIds }) : getStoriesByIdBatch(storyIds)).then(
            indexById,
          )
        : {},
    story_member_pages: storyMemberPagesMap,
    story_post_ids: storyPostIdsMap,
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

    // Look up related discussion posts by URL IDs from RSS feed items
    const relatedPostsPromise = itemsPromise.then(async items => {
      const urlIds = [...new Set(items.flatMap(item => (item?.url?.id ? [item.url.id] : [])))]
      const storyPostIdValues = Object.values(storyPostIdsMap)
      if (urlIds.length === 0) return { related_posts_by_url_id: {}, postIds: storyPostIdValues }
      const related_posts_by_url_id = await getPostIdsByUrlIds(currentUser, urlIds)
      const postIds = [
        ...new Set([...Object.values(related_posts_by_url_id).flat(), ...storyPostIdValues]),
      ]
      return { related_posts_by_url_id, postIds }
    })

    output.related_posts_by_url_id = relatedPostsPromise.then(r => r.related_posts_by_url_id)
    output.posts = relatedPostsPromise.then(r =>
      r.postIds.length > 0
        ? getPostByAnyCachedBatch(r.postIds)
            .then(posts => labelAndMaskPosts(posts, currentUser))
            .then(indexById)
        : {},
    )
    output.posts_metrics = relatedPostsPromise.then(r =>
      r.postIds.length > 0 ? getPostMetricsByAnyCachedBatch(r.postIds).then(indexById) : {},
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
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
})
