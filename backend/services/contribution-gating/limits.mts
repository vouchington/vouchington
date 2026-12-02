import {
  loadScript,
  RateLimiter,
  rateLimiterValkeyClient,
  registerScript,
} from '@data-stores/valkey-rate-limiter'
import { randomUUID } from 'node:crypto'
import { retrySaturationError } from 'valkyries'
import { getDateFromUuidv7 } from '@modules/utils/ids'
import type { BasicUser } from '@voucha/types/entities/user'
import { CONTRIBUTION_GATE_ACCOUNT_AGE_MS } from './config.mts'
import { getContributionLimitValue, getContributionLimitWindowSeconds } from './limits-config.mts'
import {
  checkWindow,
  createContributionLimitExceededError,
  isWindowAllowed,
  limitKey,
  retryAfterSecondsFromMs,
} from './limits-helpers.mts'
import { UNLIMITED_CONTRIBUTION_LIMIT } from './limit-defaults.mts'
import type {
  ContributionActionLimitStatus,
  ContributionLimitAction,
  ContributionLimitMembershipPlan,
  ContributionLimitTier,
} from './limit-types.mts'

const SHORT_PREFIX = 'contribution-action-short'
const DAILY_PREFIX = 'contribution-action-daily'

const shortLimiter = new RateLimiter({ prefix: SHORT_PREFIX, ttlSeconds: 60 })
const dailyLimiter = new RateLimiter({ prefix: DAILY_PREFIX, ttlSeconds: 86_400 })
const consumeActionWindowsScript = registerScript(
  loadScript('consume-action-windows.lua', import.meta.url),
)

export function getContributionLimitTier(
  currentUser: BasicUser,
  membershipPlan: ContributionLimitMembershipPlan,
): ContributionLimitTier {
  if (currentUser.roles.includes('administrator')) return 'admin'
  if (membershipPlan === 'pro') return 'pro'
  if (membershipPlan === 'plus') return 'plus'
  const createdAt = getDateFromUuidv7(currentUser.id)
  if (createdAt && Date.now() - createdAt.getTime() < CONTRIBUTION_GATE_ACCOUNT_AGE_MS) {
    return 'just_joined'
  }
  return 'free'
}

export async function assertWithinContributionActionLimit(
  currentUser: BasicUser,
  membershipPlan: ContributionLimitMembershipPlan,
  action: ContributionLimitAction,
): Promise<void> {
  const tier = getContributionLimitTier(currentUser, membershipPlan)
  const shortLimit = getContributionLimitValue(action, tier, 'short')
  const dailyLimit = getContributionLimitValue(action, tier, 'daily')
  if (
    (shortLimit !== UNLIMITED_CONTRIBUTION_LIMIT && shortLimit <= 0) ||
    (dailyLimit !== UNLIMITED_CONTRIBUTION_LIMIT && dailyLimit <= 0)
  ) {
    throw createContributionLimitExceededError()
  }

  const key = limitKey(currentUser.id, action)
  const keys: string[] = []
  const args: string[] = [randomUUID()]
  if (shortLimit > 0) {
    keys.push(shortLimiter.getKey(key))
    args.push(String(getContributionLimitWindowSeconds(action, tier, 'short')), String(shortLimit))
  }
  if (dailyLimit > 0) {
    keys.push(dailyLimiter.getKey(key))
    args.push(String(getContributionLimitWindowSeconds(action, tier, 'daily')), String(dailyLimit))
  }
  if (keys.length === 0) return

  const results = await retrySaturationError(() =>
    rateLimiterValkeyClient.invokeScript(consumeActionWindowsScript, {
      keys,
      args,
    }),
  )
  if (!Array.isArray(results)) {
    throw new Error('Unexpected contribution action limit result')
  }
  if (Number(results[0]) === 1) {
    throw createContributionLimitExceededError(retryAfterSecondsFromMs(Number(results[1])))
  }
}

/** Admit an asynchronous submission now; its worker checks and charges daily quota only on creation. */
export async function assertWithinContributionSubmissionLimit(
  currentUser: BasicUser,
  membershipPlan: ContributionLimitMembershipPlan,
  action: ContributionLimitAction,
): Promise<void> {
  const tier = getContributionLimitTier(currentUser, membershipPlan)
  const shortLimit = getContributionLimitValue(action, tier, 'short')
  if (shortLimit === UNLIMITED_CONTRIBUTION_LIMIT) return
  if (shortLimit <= 0) throw createContributionLimitExceededError()

  const shortWindowSeconds = getContributionLimitWindowSeconds(action, tier, 'short')
  const key = limitKey(currentUser.id, action)
  const { limited, retryAfterMs } = await shortLimiter.consume([key], {
    threshold: shortLimit + 1,
    cost: 1,
    ttlSeconds: shortWindowSeconds,
  })
  if (limited) {
    throw createContributionLimitExceededError(retryAfterSecondsFromMs(retryAfterMs))
  }
}

export async function getContributionActionLimitStatus(
  currentUser: BasicUser,
  membershipPlan: ContributionLimitMembershipPlan,
  action: ContributionLimitAction,
): Promise<ContributionActionLimitStatus> {
  const tier = getContributionLimitTier(currentUser, membershipPlan)
  const key = limitKey(currentUser.id, action)
  const [shortWindow, dailyWindow] = await Promise.all([
    checkWindow(shortLimiter, key, action, tier, 'short', false),
    checkWindow(dailyLimiter, key, action, tier, 'daily', false),
  ])
  return {
    action,
    tier,
    allowed: isWindowAllowed(shortWindow, false) && isWindowAllowed(dailyWindow, false),
    short_window: shortWindow,
    daily_window: dailyWindow,
  }
}
