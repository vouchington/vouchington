import { setPublicCacheHeaders } from '@voucha/api/cache-headers'
import app from '@voucha/api/app'
import type { Context } from '@jongleberry/api-server'
import { validateApiKey } from '@services/api-keys/validate'
import { buildPostsRssFeed } from '@services/rss-xml/posts-feed'
import { checkRssRateLimit } from '@services/rss-xml/rate-limiter'

app.route('/rss/posts').get(async (ctx: Context) => {
  const apikey = ctx.query.apikey as string | undefined
  let rateLimitId: string

  if (apikey) {
    const { valid, apiKey } = await validateApiKey(apikey, 'rss:read')
    if (!valid || !apiKey) ctx.throw(403, 'Invalid API key or insufficient permissions')
    rateLimitId = `key:${apiKey.id}`
  } else {
    if (!ctx.ip) ctx.throw(400, 'IP address required for anonymous access')
    rateLimitId = `anon:${ctx.ip}`
  }

  const limited = await checkRssRateLimit(rateLimitId, ctx.ip, 'rss-posts')
  if (limited) ctx.throw(429, 'Too Many Requests')

  const topics = ctx.query.topics as string | undefined
  const postType = ctx.query.post_type as string | undefined
  const user = ctx.query.user as string | undefined
  const after = ctx.query.after
  if (after !== undefined && typeof after !== 'string') ctx.throw(400, 'Invalid after cursor')

  const xml = await buildPostsRssFeed({
    topicSlugs: topics
      ?.split(',')
      .flatMap(s => (s.trim() ? [s.trim()] : []))
      .toSorted(),
    postType,
    username: user,
    after,
    apiKey: apikey,
  })

  if (apikey) {
    ctx.set('Cache-Control', 'private, no-store')
    ctx.set('Referrer-Policy', 'no-referrer')
  } else {
    setPublicCacheHeaders(ctx)
  }
  ctx.response.buffer(Buffer.from(xml, 'utf8'), 'application/rss+xml; charset=utf-8')
})
