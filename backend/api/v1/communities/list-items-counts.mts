import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'
import { loadCommunityForViewer } from '@services/communities'

app.route('/api/v1/communities/:idOrSlug/list-items/counts').get(async (ctx: Context) => {
  const currentUser = await getOptionalAuthAndRateLimit(
    ctx,
    'GET:/api/v1/communities/:idOrSlug/list-items/counts',
  )

  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/counts', {
    path: ctx.params,
  })
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { publicListCounts } = await loadCommunityForViewer(currentUser, idOrSlug)

  ctx.assert(publicListCounts, 500, 'Missing community list counts')

  setAnonymousPublicCacheHeaders(ctx, currentUser)

  ctx.json({ ...publicListCounts, counts_are_minimum: Boolean(currentUser) })
})
