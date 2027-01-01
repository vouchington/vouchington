import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import { getRateLimitIp } from '@ts-shared/utils/rate-limit-ip'
import onError from '@modules/on-error'
import {
  getActivityPubInboxAttemptMaxRequests,
  getActivityPubInboxAttemptWindowSeconds,
  getActivityPubInboxMaxRequests,
  getActivityPubInboxWindowSeconds,
} from './config.mts'

const activityPubInboxAttemptRateLimiter = new RateLimiter({
  prefix: 'activitypub-inbox-attempt-ip',
  ttlSeconds: 60,
})

const activityPubInboxRateLimiter = new RateLimiter({
  prefix: 'activitypub-inbox-sender',
  ttlSeconds: 60,
})

export async function recordActivityPubInboxAttempt(sourceIp: string): Promise<boolean> {
  try {
    const { limited } = await activityPubInboxAttemptRateLimiter.addAndCheck(
      [getRateLimitIp(sourceIp)],
      getActivityPubInboxAttemptMaxRequests() + 1,
      getActivityPubInboxAttemptWindowSeconds(),
    )
    return limited
  } catch (err) /* v8 ignore next 3 */ {
    onError(err instanceof Error ? err : new Error(String(err)))
    return false
  }
}

export async function isActivityPubInboxSenderRateLimited(
  senderHostname: string,
): Promise<boolean> {
  try {
    return await activityPubInboxRateLimiter.isRateLimited(
      [senderHostname],
      getActivityPubInboxMaxRequests() + 1,
      getActivityPubInboxWindowSeconds(),
    )
  } catch (err) /* v8 ignore next 3 */ {
    onError(err instanceof Error ? err : new Error(String(err)))
    return false
  }
}

export async function recordActivityPubInboxSenderDelivery(
  senderHostname: string,
): Promise<boolean> {
  try {
    const { limited } = await activityPubInboxRateLimiter.addAndCheck(
      [senderHostname],
      getActivityPubInboxMaxRequests() + 1,
      getActivityPubInboxWindowSeconds(),
    )
    return limited
  } catch (err) /* v8 ignore next 3 */ {
    onError(err instanceof Error ? err : new Error(String(err)))
    return false
  }
}

export async function recordActivityPubInboxSenderDeliveryOnce(
  senderHostname: string,
  deliveryId: string,
): Promise<boolean> {
  try {
    const { limited } = await activityPubInboxRateLimiter.consumeOnce(senderHostname, deliveryId, {
      threshold: getActivityPubInboxMaxRequests() + 1,
      ttlSeconds: getActivityPubInboxWindowSeconds(),
      recordRefusals: true,
    })
    return limited
  } catch (err) /* v8 ignore next 3 -- the internal Valkey boundary is exercised with real Valkey */ {
    onError(err instanceof Error ? err : new Error(String(err)))
    return false
  }
}
