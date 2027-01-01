import { clampAnonLimit } from '@services/pagination'
import type { Context } from '@jongleberry/api-server'

import app from '../../app.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { topicListData } from '../../topic-list-response.mts'
import { getUserTopicsCollectionPage } from '@services/entity-fetch'
import { getOptionalAuthAndRateLimit } from '../../response-helpers.mts'
import { parseAndValidatePaginatedRequest } from '../../validate-paginated-query.mts'
import {
  TOPIC_LIST_TYPES,
  TOPIC_SERVICE_LIST_TYPES,
  getCollectionRouteConfig,
  relationCollectionPaginationParser,
} from './collection-route-config.mts'
import {
  applyCacheHeaders,
  assertSetValue,
  resolveCollectionOwner,
} from './collection-route-helpers.mts'

app.route('/api/v1/users/:idOrSlug/topics/:listType').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/users/:idOrSlug/topics/:listType', relationCollectionPaginationParser)
  await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/users/:idOrSlug/topics/:listType')
  const listType = assertSetValue(ctx.params.listType, TOPIC_LIST_TYPES, 'Invalid topic list type')
  const routeConfig = getCollectionRouteConfig('topics', listType)
  const resolved = await resolveCollectionOwner(ctx, listType, {
    privateCollection: routeConfig.access === 'owner',
    visibilityField: routeConfig.visibilityField,
  })
  const serviceListType = TOPIC_SERVICE_LIST_TYPES[listType]
  const pagination = parseAndValidatePaginatedRequest(
    ctx,
    'GET:/api/v1/users/:idOrSlug/topics/:listType',
    relationCollectionPaginationParser,
    { path: true },
  )
  if (!resolved.currentUser) pagination.limit = clampAnonLimit(pagination.limit)
  const topics = await getUserTopicsCollectionPage(resolved.owner, serviceListType, pagination)
  const list = topicListData(
    resolved.currentUser,
    topics.results.map(topic => topic.id),
    Promise.resolve(topics.results),
  )
  applyCacheHeaders(ctx, !resolved.privateCollection, resolved.currentUser, resolved.owner)
  ctx.json({
    ...topics,
    results: await list.topics,
  })
})
