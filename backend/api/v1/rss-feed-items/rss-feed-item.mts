import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import app from '../../app.mts'
import { setPublicCacheHeaders } from '../../cache-headers.mts'
import type { Context } from '@jongleberry/api-server'
import { getBookmarksForEntities } from '@services/bookmarks/get'
import {
  getRssFeedItemElectionVotesByUser,
  getRssFeedItemElectionVotesByElectionId,
  getRssFeedItemElectionVotesByUserForEntity,
} from '@services/elections-votes/rss-feed-item'
import {
  getRssFeedItemByIdCachedBatch,
  getRssFeedItemElectionByIdCachedBatch,
} from '@services/entity-fetch'
import { getRssFeedItemEmbedsByItems } from '@services/rss-feed-items/get-rss-feed-item-embeds'
import { proxyRssFeedItemCoverArt } from '@services/rss-feed-items/proxy-cover-art'
import { proxyThumbnailUrls } from '@services/rss-feed-items'
import { renderRssFeedItemContentHtml } from '@services/markdown/rss-feed-items'
import { getRssFeedItemHackerNewsDetails } from '@services/urls/hacker-news-sidecars'
import { getVoteFollowContextBatch } from '@services/users/follow-context'
import { isUUID } from '@modules/utils'
import { createPaginationParser } from '@modules/pagination'
import { isAdminUser } from '@services/users'
import { createVoteClearHandler, createVoteHandler } from '../../election-vote-handler.mts'
import { rssFeedItemVoteOptions } from '@services/rss-feed-items/vote-handler-options'
import {
  apiNoRequestBody,
  apiOpenApiNoContent,
  apiRequestContract,
} from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import type { ElectionVoteRequest } from '@voucha/types/entities/election'
import {
  getOptionalAuthAndRateLimit,
  requireAuth,
  validateRequestContract,
} from '../../response-helpers.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'

app.route('/api/v1/rss-feed-items/:id').get(async (ctx: Context) => {
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/rss-feed-items/:id')
  validateRequestContract(ctx, 'GET:/api/v1/rss-feed-items/:id', { path: ctx.params })
  ctx.assert(isUUID(ctx.params.id!), 422, 'Invalid RSS feed item ID')
  const [item] = await getRssFeedItemByIdCachedBatch([ctx.params.id!])
  ctx.assert(item, 404, 'RSS feed item not found')

  const output: Record<string, unknown> = {
    rss_feed_item: proxyRssFeedItemCoverArt(item),
    rss_feed_item_election: getRssFeedItemElectionByIdCachedBatch([item.id]).then(
      elections => elections[0] ?? null,
    ),
    content_html: renderRssFeedItemContentHtml([item]).then(html => html[item.id] ?? null),
    rss_feed_item_thumbnail_url: proxyThumbnailUrls([item]),
    rss_feed_item_embeds: getRssFeedItemEmbedsByItems(
      [item],
      {},
      isAdminUser(currentUser) ? 'administrator' : 'public',
    ),
    rss_feed_item_hacker_news_references: getRssFeedItemHackerNewsDetails([item]),
  }

  if (currentUser) {
    output.bookmarks = getBookmarksForEntities(currentUser, 'rss_feed_item', [item.id]).then(
      bookmarks => (Object.keys(bookmarks).length > 0 ? bookmarks : undefined),
    )
    output.election_vote = getRssFeedItemElectionVotesByUser(currentUser.id, [item.id]).then(
      votes => votes[0] ?? null,
    )
  }

  // The dialog needs the whole article. A failed sidecar must produce an error
  // response before any part of a successful JSON body reaches the browser.
  const fields = await Promise.all(
    Object.entries(output).map(async ([key, value]) => [key, await value] as const),
  )
  ctx.set('Cache-Control', 'private, no-store')
  if (!currentUser) setPublicCacheHeaders(ctx)
  ctx.json(Object.fromEntries(fields))
})

app.route('/api/v1/rss-feed-items/:id/follow-context').get(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/rss-feed-items/:id/follow-context')
  validateRequestContract(ctx, 'GET:/api/v1/rss-feed-items/:id/follow-context', {
    path: ctx.params,
  })
  ctx.assert(isUUID(ctx.params.id!), 422, 'Invalid RSS feed item ID')

  const [item] = await getRssFeedItemByIdCachedBatch([ctx.params.id!])
  ctx.assert(item, 404, 'RSS feed item not found')

  const followContext = await getVoteFollowContextBatch(currentUser, item.id, 'rss_feed_item_votes')

  ctx.json({
    positive_by_following: followContext.positiveByFollowing,
    negative_by_following: followContext.negativeByFollowing,
  })
})

// PUT /api/v1/rss-feed-items/:id/vote
const rssFeedItemVoteHandler = createVoteHandler(rssFeedItemVoteOptions)
const clearRssFeedItemVoteHandler = createVoteClearHandler({
  ...rssFeedItemVoteOptions,
  routeKey: 'DELETE:/api/v1/rss-feed-items/:id/vote',
  requestContractOperation: 'DELETE:/api/v1/rss-feed-items/:id/vote',
})

app.route('/api/v1/rss-feed-items/:id/vote').put(async ctx => {
  apiRequestContract<'PUT:/api/v1/rss-feed-items/:id/vote', ElectionVoteRequest<'sentiment'>>(
    'PUT:/api/v1/rss-feed-items/:id/vote',
  )
  apiOpenApiNoContent('PUT:/api/v1/rss-feed-items/:id/vote', 204)
  await rssFeedItemVoteHandler(ctx)
})

app.route('/api/v1/rss-feed-items/:id/vote').delete(async ctx => {
  apiNoRequestBody('DELETE:/api/v1/rss-feed-items/:id/vote')
  apiOpenApiNoContent('DELETE:/api/v1/rss-feed-items/:id/vote', 204)
  await clearRssFeedItemVoteHandler(ctx)
})

const rssFeedItemVotesParser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { min: 1, max: 100, default: 100 },
})

// GET /api/v1/rss-feed-items/:id/votes
app.route('/api/v1/rss-feed-items/:id/votes').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/rss-feed-items/:id/votes', rssFeedItemVotesParser)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/rss-feed-items/:id/votes')
  validateRequestContract(ctx, 'GET:/api/v1/rss-feed-items/:id/votes', { path: ctx.params })
  ctx.assert(isUUID(ctx.params.id!), 422, 'Invalid ID')

  const [item] = await getRssFeedItemByIdCachedBatch([ctx.params.id!])
  ctx.assert(item, 404, 'RSS feed item not found')

  const { limit, after } = parseRuntimePagination(rssFeedItemVotesParser, ctx.query)
  const query = prepareQueryForValidation(ctx.query, rssFeedItemVotesParser.queryContract)
  if (after !== undefined) query.after = after
  if (ctx.query.limit !== undefined) query.limit = limit
  validateRequestContract(ctx, 'GET:/api/v1/rss-feed-items/:id/votes', { query })
  const collection = isAdminUser(currentUser)
    ? await getRssFeedItemElectionVotesByElectionId(ctx.params.id!, { limit, after })
    : await getRssFeedItemElectionVotesByUserForEntity(currentUser.id, ctx.params.id!, {
        limit,
        after,
      })
  ctx.json(collection)
})
