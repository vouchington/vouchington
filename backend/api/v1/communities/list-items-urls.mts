import { loadCommunityForRead } from './load-community-for-read.mts'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { communityPageQuery, communityPageQueryInput } from './query-contracts-helpers.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  getOptionalAuthAndRateLimit,
  requireAuth,
  validateRequestContract,
} from '../../response-helpers.mts'
import {
  addCommunityListItem,
  currentUserCanManageCommunityList,
  loadCommunityWithViewer,
  removeCommunityListItem,
  searchCommunityListItems,
} from '@services/communities'
import { getUrlsByIdCachedBatch } from '@services/entity-fetch'
import {
  currentUserCanFilterHostnameModeration,
  withViewerHostname,
} from '@services/urls-hostnames'
import { indexById } from '@modules/utils'

app
  .route('/api/v1/communities/:idOrSlug/list-items/urls')
  .get(async (ctx: Context) => {
    apiQuery('GET:/api/v1/communities/:idOrSlug/list-items/urls', communityPageQuery)
    const currentUser = await getOptionalAuthAndRateLimit(
      ctx,
      'GET:/api/v1/communities/:idOrSlug/list-items/urls',
    )

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community } = await loadCommunityForRead(ctx, currentUser, idOrSlug)
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/urls', {
      path: ctx.params,
    })

    const limit = ctx.query.limit ? Number(ctx.query.limit) : undefined
    const after = ctx.query.after as string | undefined
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/urls', {
      query: communityPageQueryInput(ctx.query),
    })

    const result = await searchCommunityListItems(community.id, 'url', { limit, after })
    const entityIds = result.results.map(item => item.entity_id)

    setAnonymousPublicCacheHeaders(ctx, currentUser)

    const canSeeModeration = currentUserCanFilterHostnameModeration(currentUser)
    const output: Record<string, unknown> = {
      results: result.results.map(item => ({
        __entity_type: 'community_list_item' as const,
        id: item.id,
      })),
      page_info: result.page_info,
      community_list_items: indexById(result.results),
      urls: getUrlsByIdCachedBatch(entityIds).then(urls =>
        urls.reduce<Record<string, unknown>>((acc, url) => {
          if (url) acc[url.id] = withViewerHostname(url, canSeeModeration)
          return acc
        }, {}),
      ),
    }

    ctx.setType('json')
    await ctx.pipeline(streamJsonObject(output))
  })
  .post(async (ctx: Context) => {
    const currentUser = await requireAuth(ctx, 'POST:/api/v1/communities/:idOrSlug/list-items/urls')

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
    ctx.assert(
      currentUserCanManageCommunityList(currentUser, community, membership),
      403,
      'Forbidden',
    )

    const body = (await parseJsonBody(ctx, '1mb')) as { url_id: string }
    validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/list-items/urls', {
      path: ctx.params,
      body,
    })
    ctx.assert(body.url_id, 422, 'url_id is required')

    const item = await addCommunityListItem(currentUser.id, community.id, 'url', body.url_id)

    ctx.setStatus(201)
    ctx.json({ community_list_item: item })
  })

app.route('/api/v1/communities/:idOrSlug/list-items/urls/:itemId').delete(async (ctx: Context) => {
  const currentUser = await requireAuth(
    ctx,
    'DELETE:/api/v1/communities/:idOrSlug/list-items/urls/:itemId',
  )

  const { idOrSlug, itemId } = ctx.params as { idOrSlug: string; itemId: string }
  const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
  ctx.assert(
    currentUserCanManageCommunityList(currentUser, community, membership),
    403,
    'Forbidden',
  )
  validateRequestContract(ctx, 'DELETE:/api/v1/communities/:idOrSlug/list-items/urls/:itemId', {
    path: ctx.params,
  })

  await removeCommunityListItem(currentUser.id, community.id, itemId, 'url')

  ctx.setStatus(204)
})
