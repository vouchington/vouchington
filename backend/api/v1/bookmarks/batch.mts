import { getBookmarksWorkLimit } from '@services/bookmarks/work-limits'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { upsertBookmarkBatch } from '@services/entity-relation-actions/bookmark-batch'
import { checkRouteRateLimit } from '@services/route-rate-limits'
import { applyRateLimitResult } from '@vouchington/rate-limit'

const operation = 'PUT:/api/v1/bookmarks/batch'

app.route('/api/v1/bookmarks/batch').put(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, operation)
  assertNotSuspended(currentUser)
  const viewer = ctx.req.headers['x-expected-viewer-id']
  ctx.assert(viewer === undefined || viewer === currentUser.id, 409, 'Viewer changed')
  const body = await parseJsonBody<Parameters<typeof upsertBookmarkBatch>[1]>(ctx, '64kb')
  validateRequestContract(ctx, operation, { body })
  const limit = getBookmarksWorkLimit('set_bookmark_max_targets')
  if (body.entity_ids.length > limit) {
    ctx.set('X-Bookmark-Batch-Limit', String(limit))
    ctx.throw(422, `At most ${limit} targets`)
  }
  await chargeArticles(ctx, currentUser, body.entity_ids.length)
  const entityIds = await upsertBookmarkBatch(currentUser, body)
  ctx.json({ entity_ids: entityIds })
})

// requireAuth already charged and metered the request, so this charges only the limiter.
async function chargeArticles(
  ctx: Context,
  currentUser: Awaited<ReturnType<typeof requireAuth>>,
  articles: number,
): Promise<void> {
  const session = await ctx.getSessionTokenData()
  const result = await checkRouteRateLimit(
    `${operation}/articles`,
    { userId: currentUser.id, userTrustTier: 'tt' in session ? session.tt : undefined },
    currentUser,
    { cost: articles },
  )
  // An admitted batch keeps the request limit's headers.
  if (result.limited) applyRateLimitResult(ctx, result)
}
