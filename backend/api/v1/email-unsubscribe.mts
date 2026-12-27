import { isHttpError } from 'http-errors'
import type { Context } from '@jongleberry/api-server'
import app from '../app.mts'
import { getEmailUnsubscribeCategory, unsubscribeEmailToken } from '@services/users'
import { parseJsonBody, validateRequestContract } from '../response-helpers.mts'
import { UNSUBSCRIBE_MEDIA_TYPES } from './unsubscribe-media-types.mts'

// Mail clients and scanners have no session. Opening a link must never change preferences.
app.route('/api/v1/email-unsubscribe').get(async (ctx: Context) => {
  await ctx.applyRouteRateLimit('GET:/api/v1/email-unsubscribe')
  const token = typeof ctx.query.token === 'string' ? ctx.query.token : ''
  validateRequestContract(ctx, 'GET:/api/v1/email-unsubscribe', { query: { token } })
  ctx.setStatus(302)
  ctx.set('Cache-Control', 'private, no-store')
  ctx.set('Referrer-Policy', 'no-referrer')
  ctx.set(
    'Location',
    token ? `/email/unsubscribe?token=${encodeURIComponent(token)}` : '/email/unsubscribe',
  )
  ctx.response.empty()
})

// The token alone authorizes this read. Keep it out of the preview URL.
app.route('/api/v1/email-unsubscribe/preview').post(async (ctx: Context) => {
  await ctx.applyRouteRateLimit('POST:/api/v1/email-unsubscribe/preview')
  const body = (await parseJsonBody(ctx, '10kb')) as { token: string }
  validateRequestContract(ctx, 'POST:/api/v1/email-unsubscribe/preview', { body })
  ctx.set('Cache-Control', 'private, no-store')
  ctx.json({ category: getEmailUnsubscribeCategory(body.token) })
})

app.route('/api/v1/email-unsubscribe').post(
  async (ctx: Context) => {
    await ctx.applyRouteRateLimit('POST:/api/v1/email-unsubscribe')
    const body = (await parseJsonBody(ctx, '10kb').catch((err: unknown) => {
      if (isHttpError(err) && err.status === 422) throw err
      return {}
    })) as { token?: unknown }
    const token =
      typeof body.token === 'string'
        ? body.token
        : typeof ctx.query.token === 'string'
          ? ctx.query.token
          : ''
    validateRequestContract(ctx, 'POST:/api/v1/email-unsubscribe', { body: { token } })
    await unsubscribeEmailToken(token)
    ctx.json({ ok: true })
  },
  { acceptedMediaTypes: UNSUBSCRIBE_MEDIA_TYPES },
)
