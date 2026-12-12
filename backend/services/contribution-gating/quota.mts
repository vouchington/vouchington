import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import { createCodedError } from '@vouchington/sentry'
import { CONTRIBUTION_QUOTA_EXCEEDED } from '@modules/on-error/error-codes'
import type { MembershipPlanSlug } from '@services/memberships/types'
import { DAILY_QUOTAS } from './config.mts'
import { retryAfterSecondsFromMs } from './limits-helpers.mts'

const quotaRateLimiter = new RateLimiter({
  prefix: 'contribution-quota',
  ttlSeconds: 24 * 60 * 60, // 24 hours
})

/**
 * Increments the contribution counter for the user and throws if the daily quota is exceeded.
 * Admin users bypass the quota check entirely.
 */
export async function assertWithinContributionQuota(
  userId: string,
  isAdmin: boolean,
  membershipPlan: MembershipPlanSlug | null,
): Promise<void> {
  if (isAdmin) return

  const planKey = membershipPlan ?? 'free'
  const limit = DAILY_QUOTAS[planKey]
  if (limit === Infinity) return

  // threshold = limit + 1 so users can make exactly `limit` successful calls;
  // consume limits when count + cost >= threshold, so threshold=limit would allow only limit-1 calls.
  const { limited, retryAfterMs } = await quotaRateLimiter.consume([userId], {
    threshold: limit + 1,
    cost: 1,
  })
  if (limited) {
    const retryAfterSeconds = retryAfterSecondsFromMs(retryAfterMs)
    // oxlint-disable-next-line no-mistakes/no-object-assign-error -- The HTTP error factory owns status and headers. Attach the structured response fields to that instance.
    throw Object.assign(
      createCodedError(
        429,
        'Daily contribution quota exceeded. Please try again tomorrow.',
        CONTRIBUTION_QUOTA_EXCEEDED,
      ),
      retryAfterSeconds === undefined ? {} : { retryAfterSeconds },
    )
  }
}

/**
 * Returns the current contribution quota usage without incrementing the counter.
 * Returns limit=-1 for unlimited (admin or Infinity).
 */
export async function getContributionQuota(
  userId: string,
  isAdmin: boolean,
  membershipPlan: MembershipPlanSlug | null,
): Promise<{ used: number; limit: number }> {
  if (isAdmin) {
    const counts = await quotaRateLimiter.get([userId])
    return { used: counts[0] ?? 0, limit: -1 }
  }

  const planKey = membershipPlan ?? 'free'
  const limit = DAILY_QUOTAS[planKey]
  const counts = await quotaRateLimiter.get([userId])
  return { used: counts[0] ?? 0, limit: limit === Infinity ? -1 : limit }
}
