import { loadCommunityForRead } from './load-community-for-read.mts'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'
import { getCommunityListItemCountsCached } from '@services/communities'

app.route('/api/v1/communities/:idOrSlug/list-items/counts').get(async (ctx: Context) => {
  const currentUser = await getOptionalAuthAndRateLimit(
    ctx,
    'GET:/api/v1/communities/:idOrSlug/list-items/counts',
  )

  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/list-items/counts', {
    path: ctx.params,
  })
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { community } = await loadCommunityForRead(ctx, currentUser, idOrSlug)

  const publicListCounts = await getCommunityListItemCountsCached(community.id)

  setAnonymousPublicCacheHeaders(ctx, currentUser)

  ctx.json({ ...publicListCounts, counts_are_minimum: Boolean(currentUser) })
})
