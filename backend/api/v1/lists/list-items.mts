import { mixedFeedResponse } from '../../mixed-feed-response.mts'
import { getPostPagePath, getPostCommentPagePath } from '@ts-shared/utils/post-paths'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import { clampAnonLimit, getPaginationLimits } from '@services/pagination'
import app from '../../app.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import {
  getOptionalAuthAndRateLimit,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'
import { apiQuery } from '../../api-query-contract.mts'
import {
  defineQueryContract,
  queryBoolean,
  queryInteger,
  queryString,
} from '@vouchington/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'

import { getListForWrite, searchListItems, currentUserCanViewList } from '@services/lists'
import { isAdminUser } from '@services/users'

const listItemsQuery = defineQueryContract({
  after: queryString(),
  limit: queryInteger({ minimum: 1, maximum: 100 }),
  media_type: queryString(),
  read: queryBoolean(),
})

app.route('/api/v1/lists/:id/items').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/lists/:id/items', listItemsQuery)
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/lists/:id/items')
  const query = prepareQueryForValidation(ctx.query, listItemsQuery.queryContract)
  validateRequestContract(ctx, 'GET:/api/v1/lists/:id/items', { path: ctx.params, query })
  const listId = validateUUIDParam(ctx, 'id')
  const list = await getListForWrite(listId)
  const currentUserId = currentUser?.id ?? null
  setAnonymousPublicCacheHeaders(ctx, currentUser)
  ctx.assert(list && currentUserCanViewList(currentUserId, list), 404, 'List not found')

  const {
    media_type: mediaType,
    after,
    read,
  } = query as {
    media_type?: string
    after?: string
    read?: boolean
  }
  const requestedLimit = query.limit as number | undefined
  const limit = currentUser
    ? requestedLimit
    : clampAnonLimit(requestedLimit ?? getPaginationLimits(20).default)

  const result = await searchListItems(listId, {
    mediaType,
    includeRootPostType: true,
    limit,
    after,
    ...(currentUser
      ? { currentUserId: currentUser.id, isAdministrator: isAdminUser(currentUser) }
      : {}),
    ...(read !== undefined && currentUser ? { read } : {}),
  })

  const feed = mixedFeedResponse(currentUser, result.results)
  const listItems = feed.posts.then(posts =>
    Object.fromEntries(
      result.results.map(({ root_post_type, ...item }) => {
        const post = posts[item.entity_id]
        const path =
          item.item_type === 'rss_feed_item'
            ? `/news?rss_item=${item.entity_id}`
            : post?.post_type === 'comment' && post.root_post_id && root_post_type
              ? getPostCommentPagePath(root_post_type, post.root_post_id, item.entity_id)
              : getPostPagePath(root_post_type ?? 'discussion', item.entity_id)
        return [item.id, { ...item, path }]
      }),
    ),
  )
  ctx.setType('json')
  await ctx.pipeline(
    streamJsonObject<Record<string, unknown>>({
      results: result.results.map(i => ({ __entity_type: 'list_item' as const, id: i.id })),
      page_info: result.page_info,
      list_items: listItems,
      ...feed,
    }),
  )
})
