import { setPublicCacheHeaders } from '../../cache-headers.mts'
import { userTag } from '@ts-shared/cache/cache-tags'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import renderMarkdown from '@services/markdown'
import { getPublicLandingPage } from '@services/my'
import { validateRequestContract } from '../../response-helpers.mts'

/** Renders the owner's bio the way the profile does, so both pages show the same HTML. */
async function sendPublicLandingPage(
  ctx: Context,
  landingPage: NonNullable<Awaited<ReturnType<typeof getPublicLandingPage>>>,
): Promise<void> {
  const { markdown } = landingPage.user
  const user_bio_html = markdown ? await renderMarkdown(markdown) : null
  ctx.set('Cache-Tag', userTag(landingPage.user.id))
  ctx.json({ ...landingPage, user_bio_html })
}

app.route('/api/v1/users/:username/landing-page').get(async (ctx: Context) => {
  await ctx.applyRouteRateLimit('GET:/api/v1/users/:username/landing-page')
  validateRequestContract(ctx, 'GET:/api/v1/users/:username/landing-page', { path: ctx.params })
  const landingPage = await getPublicLandingPage(ctx.params.username!)
  setPublicCacheHeaders(ctx)
  ctx.assert(landingPage, 404, 'Landing page not found')
  await sendPublicLandingPage(ctx, landingPage)
})

app.route('/api/v1/users/:username/landing-pages/:slug').get(async (ctx: Context) => {
  await ctx.applyRouteRateLimit('GET:/api/v1/users/:username/landing-pages/:slug')
  validateRequestContract(ctx, 'GET:/api/v1/users/:username/landing-pages/:slug', {
    path: ctx.params,
  })
  const landingPage = await getPublicLandingPage(ctx.params.username!, ctx.params.slug!)
  setPublicCacheHeaders(ctx)
  ctx.assert(landingPage, 404, 'Landing page not found')
  await sendPublicLandingPage(ctx, landingPage)
})
