import type { Context } from '@jongleberry/api-server'
import { enqueueBulkFetchRssFeeds } from '@queues/rss-feeds/enqueues'
import {
  WEBSUB_CALLBACK_WINDOW_SECONDS,
  WEBSUB_MAX_VALUES,
  denyWebsubSubscription,
  getWebsubDeliveryTarget,
  getWebsubNumber,
  isValidWebsubSignature,
  isWebsubEnabled,
  recordWebsubCallback,
  verifyWebsubSubscription,
} from '@services/rss-feeds/websub/index'
import { logger } from '@ts-shared/utils/logger'
import { validate as isUUID } from 'uuid'
import app from '../../app.mts'

const MAX_DELIVERY_BODY = '2mb'
const CHALLENGE_PATTERN = /^[\x20-\x7e]{1,2048}$/

// Specialized ingress (server-to-server webhook): hubs have no session and choose their own content
// type. The random id in the URL and the HMAC signature authenticate them.
const callback = app.route('/api/v1/websub/subscriptions/:id')

// The hub asks whether we really sent the request it received, or says that it was denied.
callback.get(async (ctx: Context) => {
  await limitCallback(ctx)
  const id = ctx.params.id ?? ''
  ctx.assert(isWebsubEnabled() && isUUID(id), 404, 'Not Found')
  const topicUrl = queryValue(ctx, 'hub.topic')
  ctx.assert(topicUrl, 404, 'Not Found')

  if (queryValue(ctx, 'hub.mode') === 'denied') {
    const denied = await denyWebsubSubscription({
      id,
      topicUrl,
      reason: queryValue(ctx, 'hub.reason'),
    })
    ctx.assert(denied, 404, 'Not Found')
    ctx.setStatus(204)
    ctx.response.empty()
    return
  }

  const challenge = queryValue(ctx, 'hub.challenge') ?? ''
  ctx.assert(
    queryValue(ctx, 'hub.mode') === 'subscribe' && CHALLENGE_PATTERN.test(challenge),
    404,
    'Not Found',
  )
  const leaseSeconds = parseLeaseSeconds(queryValue(ctx, 'hub.lease_seconds'))
  ctx.assert(await verifyWebsubSubscription({ id, topicUrl, leaseSeconds }), 404, 'Not Found')
  ctx.set('Cache-Control', 'private, no-store')
  ctx.set('X-Content-Type-Options', 'nosniff')
  // The challenge is the hub's text, so it is never sent as a type that a browser would render.
  ctx.response.buffer(Buffer.from(challenge), 'application/octet-stream')
})

// A delivery only says that the feed changed. Its body is checked against the signature and dropped:
// the worker fetches the feed from its own URL.
callback.post(
  async (ctx: Context) => {
    await limitCallback(ctx)
    const id = ctx.params.id ?? ''
    ctx.assert(isUUID(id), 404, 'Not Found')
    const target = await getWebsubDeliveryTarget(id)
    // 410 tells the hub to forget a subscription that we deleted or replaced.
    ctx.assert(target, 410, 'Gone')
    const body = await ctx.request.buffer(MAX_DELIVERY_BODY)
    const signature = ctx.req.headers['x-hub-signature']
    const isSigned = isValidWebsubSignature(
      typeof signature === 'string' ? signature : undefined,
      body,
      target.secret,
    )
    // The specification acknowledges a badly signed delivery and ignores it, so that a forger learns
    // nothing and a hub does not retry.
    if (!isSigned) {
      logger.warn('Rejected WebSub delivery signature', {
        event: 'websub_delivery_rejected',
        subscriptionId: id,
      })
    } else if (isWebsubEnabled()) {
      await enqueueBulkFetchRssFeeds([target.rssFeedId], {
        ttl: getWebsubNumber('delivery_fetch_min_interval_ms'),
        deduplicationScope: 'request',
      })
    }
    ctx.setStatus(202)
    ctx.json({ received: true })
  },
  { acceptedMediaTypes: ['*/*'] },
)

async function limitCallback(ctx: Context): Promise<void> {
  ctx.assert(ctx.ip, 400, 'Missing source IP')
  if (await recordWebsubCallback(ctx.ip)) {
    ctx.set('Retry-After', String(WEBSUB_CALLBACK_WINDOW_SECONDS))
    ctx.throw(429, 'Too Many Requests')
  }
}

function queryValue(ctx: Context, name: string): string | null {
  const value = ctx.query[name]
  return typeof value === 'string' ? value : null
}

// Older hubs leave the lease out. We then assume they granted what we asked for.
function parseLeaseSeconds(value: string | null): number {
  const seconds = value && /^\d{1,10}$/.test(value) ? Number(value) : 0
  return seconds > 0
    ? Math.min(seconds, WEBSUB_MAX_VALUES.lease_seconds)
    : getWebsubNumber('lease_seconds')
}
