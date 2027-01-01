import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import type { BasicUser } from '@voucha/types/entities/user'
import { UNLIMITED_CONTRIBUTION_LIMIT } from './limit-defaults.mts'
import { getContributionLimitValue, getContributionLimitWindowSeconds } from './limits-config.mts'
import {
  createContributionLimitExceededError,
  limitKey,
  retryAfterSecondsFromMs,
} from './limits-helpers.mts'
import { getContributionLimitTier } from './limits.mts'
import type { ContributionLimitMembershipPlan } from './limit-types.mts'

const rssFeedDailyLimiter = new RateLimiter({
  prefix: 'contribution-action-daily',
  ttlSeconds: 86_400,
})

/** Charge a durable import row at most once within the daily sliding window. */
export async function assertWithinRssFeedImportDailyLimit(
  currentUser: BasicUser,
  membershipPlan: ContributionLimitMembershipPlan,
  importRowId: string,
): Promise<void> {
  const action = 'rss_feed'
  const tier = getContributionLimitTier(currentUser, membershipPlan)
  const limit = getContributionLimitValue(action, tier, 'daily')
  if (limit === UNLIMITED_CONTRIBUTION_LIMIT) return
  if (limit <= 0) throw createContributionLimitExceededError()

  const { limited, retryAfterMs } = await rssFeedDailyLimiter.consumeOnce(
    limitKey(currentUser.id, action),
    importRowId,
    {
      threshold: limit + 1,
      ttlSeconds: getContributionLimitWindowSeconds(action, tier, 'daily'),
    },
  )
  if (limited) {
    throw createContributionLimitExceededError(retryAfterSecondsFromMs(retryAfterMs))
  }
}
