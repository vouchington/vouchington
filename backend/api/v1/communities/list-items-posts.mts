import { experienceFeedWire } from '../../native-experience-response.mts'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { buildCommunityListItemsOutput } from './list-items-output.mts'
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
  loadCommunityForViewer,
  loadCommunityWithViewer,
  removeCommunityListItem,
  searchCommunityListItems,
} from '@services/communities'
import { attachPostProvenance } from '@services/content-provenance'
import { getPostByAnyCachedBatch, getPostMetricsByAnyCachedBatch } from '@services/entity-fetch'

app
  .route('/api/v1/communities/:idOrSlug/list-items/posts')
  .get(async (ctx: Context) => {
    apiQuery('GET:/api/v1/communities/:idOrSlug/list-items/posts', communityPageQuery)
    const currentUser = await getOptionalAuthAndRateLimit(
      ctx,
      'GET:/api/v1/communities/:idOrSlug/list-items/posts',
    )

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community } = await loadCommunityForViewer(currentUser, idOrSlug)
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/posts', {
      path: ctx.params,
    })

    const limit = ctx.query.limit ? Number(ctx.query.limit) : undefined
    const after = ctx.query.after as string | undefined
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/posts', {
      query: communityPageQueryInput(ctx.query),
    })

    const result = await searchCommunityListItems(community.id, 'post', {
      limit,
      after,
      currentUser,
    })

    setAnonymousPublicCacheHeaders(ctx, currentUser)

    const output = buildCommunityListItemsOutput(result, {
      name: 'posts',
      getEntities: ids =>
        getPostByAnyCachedBatch(ids).then(posts => attachPostProvenance(posts, currentUser)),
      getMetrics: getPostMetricsByAnyCachedBatch,
    })

    ctx.setType('json')
    await ctx.pipeline(streamJsonObject(experienceFeedWire(ctx, output)))
  })
  .post(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'POST:/api/v1/communities/:idOrSlug/list-items/posts',
    )

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
    ctx.assert(
      currentUserCanManageCommunityList(currentUser, community, membership),
      403,
      'Forbidden',
    )

    const body = (await parseJsonBody(ctx, '1mb')) as { post_id: string }
    validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/list-items/posts', {
      path: ctx.params,
      body,
    })
    ctx.assert(body.post_id, 422, 'post_id is required')

    const item = await addCommunityListItem(currentUser.id, community.id, 'post', body.post_id)

    ctx.setStatus(201)
    ctx.json({ community_list_item: item })
  })

app.route('/api/v1/communities/:idOrSlug/list-items/posts/:itemId').delete(async (ctx: Context) => {
  const currentUser = await requireAuth(
    ctx,
    'DELETE:/api/v1/communities/:idOrSlug/list-items/posts/:itemId',
  )

  const { idOrSlug, itemId } = ctx.params as { idOrSlug: string; itemId: string }
  const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
  ctx.assert(
    currentUserCanManageCommunityList(currentUser, community, membership),
    403,
    'Forbidden',
  )
  validateRequestContract(ctx, 'DELETE:/api/v1/communities/:idOrSlug/list-items/posts/:itemId', {
    path: ctx.params,
  })

  await removeCommunityListItem(currentUser.id, community.id, itemId, 'post')

  ctx.setStatus(204)
})
