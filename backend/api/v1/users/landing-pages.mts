import { setPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { getPublicLandingPage } from '@services/my'
import { validateRequestContract } from '../../response-helpers.mts'

app.route('/api/v1/users/:username/landing-page').get(async (ctx: Context) => {
  await ctx.applyRouteRateLimit('GET:/api/v1/users/:username/landing-page')
  validateRequestContract(ctx, 'GET:/api/v1/users/:username/landing-page', { path: ctx.params })
  const landingPage = await getPublicLandingPage(ctx.params.username!)
  ctx.assert(landingPage, 404, 'Landing page not found')
  setPublicCacheHeaders(ctx)
  ctx.json(landingPage)
})

app.route('/api/v1/users/:username/landing-pages/:slug').get(async (ctx: Context) => {
  await ctx.applyRouteRateLimit('GET:/api/v1/users/:username/landing-pages/:slug')
  validateRequestContract(ctx, 'GET:/api/v1/users/:username/landing-pages/:slug', {
    path: ctx.params,
  })
  const landingPage = await getPublicLandingPage(ctx.params.username!, ctx.params.slug!)
  ctx.assert(landingPage, 404, 'Landing page not found')
  setPublicCacheHeaders(ctx)
  ctx.json(landingPage)
})
