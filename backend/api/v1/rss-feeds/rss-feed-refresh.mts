import type { Context } from '@jongleberry/api-server'
import { getRssFeedByIdCached } from '@services/entity-fetch'
import { refreshRssFeedAsCurrentUser } from '@services/rss-feeds'
import { currentUserCanRefreshRssFeed } from '@services/rss-feeds/authorization'
import { defineQueryContract, queryBoolean } from '@vouchington/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import app from '../../app.mts'
import {
  parseJsonBody,
  requireAuthAndRateLimit,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'
import { apiRequestContract } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'

const refreshRssFeedQueryContract = defineQueryContract({ force: queryBoolean() })

app.route('/api/v1/rss-feeds/:id/refreshes').post(async (ctx: Context) => {
  apiRequestContract<'POST:/api/v1/rss-feeds/:id/refreshes', { force?: boolean }>(
    'POST:/api/v1/rss-feeds/:id/refreshes',
  )
  apiQuery('POST:/api/v1/rss-feeds/:id/refreshes', refreshRssFeedQueryContract)
  const currentUser = await requireAuthAndRateLimit(
    ctx,
    currentUserCanRefreshRssFeed,
    'POST:/api/v1/rss-feeds/:id/refreshes',
  )
  const rssFeed = await getRssFeedByIdCached(validateUUIDParam(ctx, 'id'))
  ctx.assert(rssFeed, 404, 'RSS feed not found')

  const query = prepareQueryForValidation(ctx.query, refreshRssFeedQueryContract.queryContract)
  validateRequestContract(ctx, 'POST:/api/v1/rss-feeds/:id/refreshes', { path: ctx.params, query })

  const useBodyForce = ctx.query.force === undefined && ctx.request.is('json')
  const body = useBodyForce ? ((await parseJsonBody(ctx, '1mb')) as { force?: unknown }) : {}
  validateRequestContract(ctx, 'POST:/api/v1/rss-feeds/:id/refreshes', { body })
  const force = useBodyForce ? body.force === true : query.force === true
  const refresh = await refreshRssFeedAsCurrentUser(currentUser, rssFeed.id, force)
  ctx.json({ success: true, message: 'RSS feed refresh enqueued', ...refresh })
})
