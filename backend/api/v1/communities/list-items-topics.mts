import { loadCommunityForRead } from './load-community-for-read.mts'
import { isUniqueViolation } from '@vouchington/postgres'
import { topicListData } from '../../topic-list-response.mts'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { buildCommunityListItemsOutput } from './list-items-output.mts'
import { communityPageQuery, communityPageQueryInput } from './query-contracts-helpers.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import createHttpError from 'http-errors'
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
import { getTopicByAnyCachedBatch } from '@services/entity-fetch'

app
  .route('/api/v1/communities/:idOrSlug/list-items/topics')
  .get(async (ctx: Context) => {
    apiQuery('GET:/api/v1/communities/:idOrSlug/list-items/topics', communityPageQuery)
    const currentUser = await getOptionalAuthAndRateLimit(
      ctx,
      'GET:/api/v1/communities/:idOrSlug/list-items/topics',
    )

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community } = await loadCommunityForRead(ctx, currentUser, idOrSlug)
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/topics', {
      path: ctx.params,
    })

    const limit = ctx.query.limit ? Number(ctx.query.limit) : undefined
    const after = ctx.query.after as string | undefined
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/topics', {
      query: communityPageQueryInput(ctx.query),
    })

    const result = await searchCommunityListItems(community.id, 'topic', { limit, after })

    setAnonymousPublicCacheHeaders(ctx, currentUser)

    const ids = result.results.map(item => item.entity_id)
    const list = topicListData(currentUser, ids, getTopicByAnyCachedBatch(ids))
    const output = buildCommunityListItemsOutput(result, {
      name: 'topics',
      getEntities: () => list.topics,
      getMetrics: () => list.metrics,
    })

    ctx.setType('json')
    await ctx.pipeline(streamJsonObject(output))
  })
  .post(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'POST:/api/v1/communities/:idOrSlug/list-items/topics',
    )

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
    ctx.assert(
      currentUserCanManageCommunityList(currentUser, community, membership),
      403,
      'Forbidden',
    )

    const body = (await parseJsonBody(ctx, '1mb')) as { topic_id: string }
    validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/list-items/topics', {
      path: ctx.params,
      body,
    })
    ctx.assert(body.topic_id, 422, 'topic_id is required')

    const item = await addCommunityListItem(
      currentUser.id,
      community.id,
      'topic',
      body.topic_id,
    ).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw createHttpError(409, 'Item already in list')
      throw err
    })

    ctx.setStatus(201)
    ctx.json({ community_list_item: item })
  })

app
  .route('/api/v1/communities/:idOrSlug/list-items/topics/:itemId')
  .delete(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'DELETE:/api/v1/communities/:idOrSlug/list-items/topics/:itemId',
    )

    const { idOrSlug, itemId } = ctx.params as { idOrSlug: string; itemId: string }
    const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
    ctx.assert(
      currentUserCanManageCommunityList(currentUser, community, membership),
      403,
      'Forbidden',
    )
    validateRequestContract(ctx, 'DELETE:/api/v1/communities/:idOrSlug/list-items/topics/:itemId', {
      path: ctx.params,
    })

    await removeCommunityListItem(currentUser.id, community.id, itemId, 'topic')

    ctx.setStatus(204)
  })
