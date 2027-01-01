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
import { getUrlHostnameByAnyCachedBatch } from '@services/entity-fetch'
import { currentUserCanFilterHostnameModeration, toViewerHostname } from '@services/urls-hostnames'
import { isAdminUser } from '@services/users'
import { indexById } from '@modules/utils'

app
  .route('/api/v1/communities/:idOrSlug/list-items/domains')
  .get(async (ctx: Context) => {
    apiQuery('GET:/api/v1/communities/:idOrSlug/list-items/domains', communityPageQuery)
    const currentUser = await getOptionalAuthAndRateLimit(
      ctx,
      'GET:/api/v1/communities/:idOrSlug/list-items/domains',
    )

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community } = await loadCommunityForRead(ctx, currentUser, idOrSlug)
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/domains', {
      path: ctx.params,
    })

    const limit = ctx.query.limit ? Number(ctx.query.limit) : undefined
    const after = ctx.query.after as string | undefined
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/domains', {
      query: communityPageQueryInput(ctx.query),
    })

    const result = await searchCommunityListItems(community.id, 'url_hostname', {
      limit,
      after,
      currentUser,
    })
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
      url_hostnames: getUrlHostnameByAnyCachedBatch(entityIds).then(hostnames =>
        hostnames.reduce<Record<string, unknown>>((acc, hostname) => {
          if (hostname) acc[hostname.id] = toViewerHostname(hostname, canSeeModeration)
          return acc
        }, {}),
      ),
    }

    ctx.setType('json')
    await ctx.pipeline(streamJsonObject(output))
  })
  .post(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'POST:/api/v1/communities/:idOrSlug/list-items/domains',
    )

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
    ctx.assert(
      currentUserCanManageCommunityList(currentUser, community, membership),
      403,
      'Forbidden',
    )

    const body = (await parseJsonBody(ctx, '1mb')) as { url_hostname_id: string }
    validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/list-items/domains', {
      path: ctx.params,
      body,
    })
    ctx.assert(body.url_hostname_id, 422, 'url_hostname_id is required')

    const item = await addCommunityListItem(
      currentUser.id,
      community.id,
      'url_hostname',
      body.url_hostname_id,
      { isAdministrator: isAdminUser(currentUser) },
    )

    ctx.setStatus(201)
    ctx.json({ community_list_item: item })
  })

app
  .route('/api/v1/communities/:idOrSlug/list-items/domains/:itemId')
  .delete(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'DELETE:/api/v1/communities/:idOrSlug/list-items/domains/:itemId',
    )

    const { idOrSlug, itemId } = ctx.params as { idOrSlug: string; itemId: string }
    const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
    ctx.assert(
      currentUserCanManageCommunityList(currentUser, community, membership),
      403,
      'Forbidden',
    )
    validateRequestContract(
      ctx,
      'DELETE:/api/v1/communities/:idOrSlug/list-items/domains/:itemId',
      {
        path: ctx.params,
      },
    )

    await removeCommunityListItem(currentUser.id, community.id, itemId, 'url_hostname')

    ctx.setStatus(204)
  })
