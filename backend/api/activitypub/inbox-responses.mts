import type { Context } from '@jongleberry/api-server'

export function acknowledgeActivityPubDelivery(ctx: Context): void {
  ctx.setStatus(202)
  ctx.json({ received: true })
}

export function rejectRateLimitedActivityPubDelivery(
  ctx: Context,
  retryAfterSeconds: number,
): never {
  ctx.set('Retry-After', String(retryAfterSeconds))
  ctx.throw(429, 'Too Many Requests')
}

export function rejectBackedUpActivityPubDelivery(ctx: Context): never {
  ctx.set('Retry-After', '60')
  ctx.throw(503, 'Inbox temporarily unavailable')
}
