import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import onError from '@modules/on-error'
import { getRateLimitIp } from '@ts-shared/utils/rate-limit-ip'
import { getWebsubNumber } from './config.mts'

export const WEBSUB_CALLBACK_WINDOW_SECONDS = 60

const callbackRateLimiter = new RateLimiter({
  prefix: 'websub-callback-ip',
  ttlSeconds: WEBSUB_CALLBACK_WINDOW_SECONDS,
})

/** One hub delivers for many feeds from few addresses, so this limit is above the route limits. */
export async function recordWebsubCallback(sourceIp: string): Promise<boolean> {
  try {
    const { limited } = await callbackRateLimiter.addAndCheck(
      [getRateLimitIp(sourceIp)],
      getWebsubNumber('callback_requests_per_ip_per_minute') + 1,
      WEBSUB_CALLBACK_WINDOW_SECONDS,
    )
    return limited
  } catch (err) /* v8 ignore next 3 */ {
    onError(err instanceof Error ? err : new Error(String(err)))
    return false
  }
}
