import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { searchFollowedFeed } from '@services/lists'
import { isAdminUser } from '@services/users'
import { defineQueryContract, queryInteger, queryString } from '@vouchington/pagination'
import { newsFeedResponse } from '../../news-feed-response.mts'
import { hydrateNewsItems } from '@services/stories/news-item-hydration'
import { feedBookmarks } from '../../feed-bookmarks-response.mts'
import { postFeedResponse } from '../../post-feed-response.mts'
import { setPrivateNoStoreCacheHeaders } from '../../cache-headers.mts'
import { apiQuery } from '../../api-query-contract.mts'
import app from '../../app.mts'
import { requireAuth, validateRequestContract } from '../../response-helpers.mts'

const feedQuery = defineQueryContract({
  after: queryString(),
  limit: queryInteger({ minimum: 1, maximum: 100 }),
})

app.route('/api/v1/lists/feed').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/lists/feed', feedQuery)
  setPrivateNoStoreCacheHeaders(ctx)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/lists/feed')
  const query = prepareQueryForValidation(ctx.query, feedQuery.queryContract)
  validateRequestContract(ctx, 'GET:/api/v1/lists/feed', { query })
  const page = await searchFollowedFeed(currentUser.id, {
    isAdministrator: isAdminUser(currentUser),
    after: query.after as string | undefined,
    limit: query.limit as number | undefined,
  })
  const postIds = page.results.flatMap(item => (item.item_type === 'post' ? [item.entity_id] : []))
  const newsIds = page.results.flatMap(item =>
    item.item_type === 'rss_feed_item' ? [item.entity_id] : [],
  )
  const posts = postFeedResponse(currentUser, postIds)
  const news = newsFeedResponse(currentUser, hydrateNewsItems(newsIds))
  ctx.setType('json')
  await ctx.pipeline(
    streamJsonObject<Record<string, unknown>>({
      results: page.results.map(({ id }) => ({ __entity_type: 'list_item', id })),
      list_items: Object.fromEntries(page.results.map(item => [item.id, item])),
      page_info: page.page_info,
      ...news,
      ...posts,
      // Keep related discussions alongside explicit list posts, preferring the latter's previews.
      posts: combineRecords(news.posts, posts.posts),
      posts_metrics: combineRecords(news.posts_metrics, posts.posts_metrics),
      ...feedBookmarks(currentUser, { posts: posts.posts, rss_feed_items: news.rss_feed_items }),
      election_votes: combineRecords(news.election_votes, posts.election_votes),
    }),
  )
})

async function combineRecords(
  first: Promise<object | undefined>,
  second: Promise<object | undefined>,
) {
  const [left, right] = await Promise.all([first, second])
  return { ...left, ...right }
}
