import { createPaginationParser } from '@modules/pagination'
import { getUserShares } from '@services/follower-distributions/user-shares'
import { clampAnonLimit } from '@services/pagination'
import app from '../../app.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { setPrivateNoStoreCacheHeaders } from '../../cache-headers.mts'
import { getOptionalAuthAndRateLimit } from '../../response-helpers.mts'
import { parseAndValidatePaginatedRequest } from '../../validate-paginated-query.mts'

const parser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { min: 1, max: 100, default: 25 },
})

app.route('/api/v1/users/:idOrSlug/shares').get(async ctx => {
  apiQuery('GET:/api/v1/users/:idOrSlug/shares', parser)
  setPrivateNoStoreCacheHeaders(ctx)
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/users/:idOrSlug/shares')
  const { limit, after } = parseAndValidatePaginatedRequest(
    ctx,
    'GET:/api/v1/users/:idOrSlug/shares',
    parser,
    { path: true },
  )
  ctx.json(
    await getUserShares(currentUser, ctx.params.idOrSlug!, {
      limit: currentUser ? limit : clampAnonLimit(limit),
      after,
    }),
  )
})
