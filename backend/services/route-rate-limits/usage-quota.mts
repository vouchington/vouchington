import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import onError from '@modules/on-error'
import { trackApiUsage, type ApiUsage } from '@services/analytics'
import { isRouteRateLimitEnabled } from './config.mts'
import { USAGE_QUOTA_WINDOW_SECONDS } from './usage-policy.mts'
import type {
  UsageIdentity,
  UsageQuota,
  UsageQuotaCheck,
  UsageScopeClass,
  UsageSettlement,
  UsageSurface,
} from './usage-types.mts'

// Outcome-based quota, separate from the attempt-based route limiter: that one counts every attempt
// (including rejected ones) to throttle abuse, this one counts only requests the API served, so a
// client is never charged for a failure that was ours. Valkey is the only store; there is no ledger.
const usageLimiter = new RateLimiter({
  prefix: 'usage-quota',
  ttlSeconds: USAGE_QUOTA_WINDOW_SECONDS,
})

// Injectable so a Valkey failure can be exercised without breaking the shared Valkey instance.
type UsageQuotaDependencies = {
  limiter: Pick<RateLimiter, 'add' | 'isRateLimited'>
  reportError: (error: Error) => void
}

const defaultDependencies: UsageQuotaDependencies = {
  limiter: usageLimiter,
  reportError: onError,
}

// Every MCP audience draws on the same owner bucket; analytics still distinguishes staff from
// member requests. REST has its own bucket. Read and write allowances keep separate buckets so
// REST reads (and read-only MCP credentials) cannot exhaust the smaller write quota; MCP classifies
// per credential scopes, so write-capable MCP credentials charge reads to the write bucket.
// Minting credentials never widens an allowance.
function userBucketId(surface: UsageSurface, scopeClass: UsageScopeClass, userId: string): string {
  const bucket = surface === 'mcp_admin' ? 'mcp_user' : surface
  return `${bucket}:${scopeClass}:user:${userId}`
}

// A 429 was refused before it ran and an actual 5xx is the API's failure, so neither is charged.
// Everything else, including a 4xx the caller caused, is a request the API served.
function usageUnitsForStatus(statusCode: number): number {
  return statusCode === 429 || statusCode >= 500 ? 0 : 1
}

// Read-only: a rejected request must not consume the quota it was rejected for. Fails open.
export async function checkUsageQuota(
  surface: UsageSurface,
  userId: string,
  scopeClass: UsageScopeClass,
  quota: UsageQuota,
  { limiter, reportError }: UsageQuotaDependencies = defaultDependencies,
): Promise<UsageQuotaCheck> {
  if (!isRouteRateLimitEnabled()) return { limited: false, retryAfterSeconds: 0 }
  try {
    const limited = await limiter.isRateLimited(
      [userBucketId(surface, scopeClass, userId)],
      quota.limit,
      quota.windowSeconds,
    )
    return { limited, retryAfterSeconds: limited ? quota.windowSeconds : 0 }
  } catch (err) {
    reportError(err instanceof Error ? err : new Error(String(err)))
    return { limited: false, retryAfterSeconds: 0 }
  }
}

// Charges the quota once the response status is known, then reports the request to analytics. The
// metric is emitted whether or not enforcement is on, so a disabled limiter still measures usage.
// Never rejects: a Valkey failure is reported and the usage event is still emitted, and the
// analytics emitter reports its own delivery failures, so callers may fire and forget.
export async function settleUsage(
  settlement: UsageSettlement,
  { limiter, reportError }: UsageQuotaDependencies = defaultDependencies,
): Promise<void> {
  const units = settlement.units ?? usageUnitsForStatus(settlement.statusCode)
  // Anonymous REST has no aggregate enforcement reader; analytics already records its usage.
  // Avoid growing a sorted set with one member per anonymous request.
  if (units > 0 && settlement.identity.credential !== 'anonymous' && isRouteRateLimitEnabled()) {
    try {
      await limiter.add([
        userBucketId(settlement.surface, settlement.scopeClass, settlement.identity.userId),
      ])
    } catch (err) {
      reportError(err instanceof Error ? err : new Error(String(err)))
    }
  }
  trackApiUsage(toApiUsage(settlement, units), settlement.eventId)
}

function toApiUsage(settlement: UsageSettlement, units: number): ApiUsage {
  return {
    surface: settlement.surface,
    ...identityDimensions(settlement.identity),
    plan: settlement.plan,
    scope_class: settlement.scopeClass,
    unit: 'request',
    units,
    status_code: settlement.statusCode,
    quota_limit: settlement.quota.limit,
    duration_ms: Math.round(settlement.durationMs),
  }
}

function identityDimensions(
  identity: UsageIdentity,
): Pick<ApiUsage, 'credential' | 'user_id' | 'api_key_id' | 'oauth_client_id' | 'oauth_grant_id'> {
  switch (identity.credential) {
    case 'api_key':
      return { credential: 'api_key', user_id: identity.userId, api_key_id: identity.apiKeyId }
    case 'oauth':
      return {
        credential: 'oauth',
        user_id: identity.userId,
        oauth_client_id: identity.oauthClientId,
        oauth_grant_id: identity.oauthGrantId,
      }
    case 'session':
      return { credential: 'session', user_id: identity.userId }
    case 'anonymous':
      return { credential: 'anonymous' }
  }
}
