import type { Context } from '@jongleberry/api-server'
import { checkRssRateLimit } from '@services/rss-xml/rate-limiter'
import { buildSharesFeed } from '@services/rss-xml/shares'
import app from '@voucha/api/app'

app.route('/rss/users/:idOrSlug/shared').get(async (ctx: Context) => {
  ctx.set('Cache-Control', 'private, no-store')
  if (!ctx.ip) ctx.throw(400, 'IP address required for anonymous access')
  if (await checkRssRateLimit(`anon:${ctx.ip}`, ctx.ip, 'rss-shares'))
    ctx.throw(429, 'Too Many Requests')
  const xml = await buildSharesFeed(ctx.params.idOrSlug!)
  ctx.response.buffer(Buffer.from(xml, 'utf8'), 'application/rss+xml; charset=utf-8')
})
