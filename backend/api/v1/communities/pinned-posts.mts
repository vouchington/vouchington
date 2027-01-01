import { loadCommunityForRead } from './load-community-for-read.mts'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  getOptionalAuthAndRateLimit,
  requireAuth,
  validateRequestContract,
} from '../../response-helpers.mts'
import {
  loadCommunityForModerator,
  getPinnedPosts,
  setPinnedPosts,
} from '@services/communities'

app.route('/api/v1/communities/:idOrSlug/pinned-posts').get(async (ctx: Context) => {
  const currentUser = await getOptionalAuthAndRateLimit(
    ctx,
    'GET:/api/v1/communities/:idOrSlug/pinned-posts',
  )
  const { idOrSlug } = ctx.params as { idOrSlug: string }

  const { community } = await loadCommunityForRead(ctx, currentUser, idOrSlug)
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/pinned-posts', {
    path: ctx.params,
  })

  const pinnedPosts = await getPinnedPosts(community.id, currentUser ?? null)

  setAnonymousPublicCacheHeaders(ctx, currentUser)

  ctx.json({ pinned_posts: pinnedPosts })
})

app.route('/api/v1/communities/:idOrSlug/pinned-posts').put(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'PUT:/api/v1/communities/:idOrSlug/pinned-posts')

  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { community } = await loadCommunityForModerator(currentUser, idOrSlug)

  const body = (await parseJsonBody(ctx, '1mb')) as { post_ids: string[] }
  validateRequestContract(ctx, 'PUT:/api/v1/communities/:idOrSlug/pinned-posts', {
    path: ctx.params,
    body,
  })

  const pinnedPosts = await setPinnedPosts(currentUser, community.id, body.post_ids)

  ctx.json({ pinned_posts: pinnedPosts })
})
