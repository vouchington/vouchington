import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { listSeriesRelationships } from '@services/posts/experience-series-relationships'
import { removeSeriesRelationship } from '@services/entity-relation-actions/experience-series-bookmark'
import { assertNotSuspended } from '@services/users'
import { buildPageInfo, createPaginationParser, decodeScopedUuidCursor } from '@modules/pagination'
import { requireAuth, validateRequestContract, validateUUIDParam } from '../../response-helpers.mts'
import { apiResponse } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'

const seriesParser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { min: 1, max: 100, default: 25 },
})

app.route('/api/v1/my/experience-series').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/experience-series', seriesParser)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/experience-series')

  const options = parseRuntimePagination(seriesParser, ctx.query)
  const query = prepareQueryForValidation(ctx.query, seriesParser.queryContract)
  if (ctx.query.limit !== undefined) query.limit = options.limit
  validateRequestContract(ctx, 'GET:/api/v1/my/experience-series', { query })
  const scope = `my-experience-series:${currentUser.id}`
  const afterId = options.after
    ? decodeScopedUuidCursor(options.after, scope, 'Invalid cursor format').id
    : undefined
  const { results, hasNextPage } = await listSeriesRelationships(currentUser.id, {
    limit: options.limit,
    afterId,
  })
  ctx.json(
    apiResponse('GET:/api/v1/my/experience-series', {
      results,
      page_info: buildPageInfo(results, { hasNextPage, getCursor: row => ({ id: row.id, scope }) }),
    }),
  )
})

app.route('/api/v1/my/experience-series/:id/:predicate').delete(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'DELETE:/api/v1/my/experience-series/:id/:predicate')
  assertNotSuspended(currentUser)

  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'DELETE:/api/v1/my/experience-series/:id/:predicate', {
    path: ctx.params,
  })

  await removeSeriesRelationship(currentUser, id, ctx.params.predicate!)
  ctx.setStatus(204)
})
