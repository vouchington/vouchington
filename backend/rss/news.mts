import { setPublicCacheHeaders } from '@voucha/api/cache-headers'
import app from '@voucha/api/app'
import type { Context } from '@jongleberry/api-server'
import { validateApiKey } from '@services/api-keys/validate'
import { buildNewsFeed } from '@services/rss-xml/news-feed'
import { checkRssRateLimit } from '@services/rss-xml/rate-limiter'
import { readFeedParam, readFeedSlugs } from './feed-params.mts'

app.route('/rss/news').get(async (ctx: Context) => {
  const apikey = readFeedParam(ctx, 'apikey')
  const topicSlugs = readFeedSlugs(ctx, 'topics')
  const sourceTopicSlugs = readFeedSlugs(ctx, 'sources')
  const categoryTopicSlugs = readFeedSlugs(ctx, 'category_topic')
  let rateLimitId: string

  if (apikey) {
    const { valid, apiKey } = await validateApiKey(apikey, 'rss:read')
    if (!valid || !apiKey) ctx.throw(403, 'Invalid API key or insufficient permissions')
    rateLimitId = `key:${apiKey.id}`
  } else {
    if (!ctx.ip) ctx.throw(400, 'IP address required for anonymous access')
    rateLimitId = `anon:${ctx.ip}`
  }

  const limited = await checkRssRateLimit(rateLimitId, ctx.ip, 'rss-news')
  if (limited) ctx.throw(429, 'Too Many Requests')

  const xml = await buildNewsFeed({
    topicSlugs,
    sourceTopicSlugs,
    categoryTopicSlugs,
  })

  if (apikey) {
    ctx.set('Cache-Control', 'private, no-store')
    ctx.set('Referrer-Policy', 'no-referrer')
  } else {
    setPublicCacheHeaders(ctx)
  }
  ctx.response.buffer(Buffer.from(xml, 'utf8'), 'application/rss+xml; charset=utf-8')
})
