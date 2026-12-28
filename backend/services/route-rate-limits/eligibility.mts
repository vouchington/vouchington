import { getRouteConfig } from './config.mts'
import { getRateLimitKeyDimensions } from './identity.mts'
import type { RateLimitIdentities } from './types.mts'

// Include routes inferred by HTTP method as well as registered auth routes.
export function keepsAddressLimit(routeKey: string): boolean {
  const path = routeKey.slice(routeKey.indexOf(':') + 1)
  return (
    !path.startsWith('/api/v1/') ||
    path.startsWith('/api/v1/auth/') ||
    path.startsWith('/api/v1/oauth/') ||
    path === '/api/v1/session' ||
    path.startsWith('/api/v1/app-attestation/') ||
    path.startsWith('/api/v1/my/email-addresses') ||
    path === '/api/v1/email-unsubscribe' ||
    path.startsWith('/api/v1/communities/invite-') ||
    path.includes('verification') ||
    path.includes('recovery')
  )
}

function keepsMissingBotChallengeOnRouteLimit(routeKey: string): boolean {
  const path = routeKey.slice(routeKey.indexOf(':') + 1)
  return keepsAddressLimit(routeKey) || path.includes('invite') || path.includes('invitation')
}

export function usesMissingBotChallengeLimit(
  routeKey: string,
  identities: RateLimitIdentities,
): boolean {
  const keyIdentities = getRateLimitKeyDimensions(identities)
  const routeEntry = getRouteConfig(routeKey)
  return Boolean(
    keyIdentities.ip &&
    keyIdentities.uid &&
    keyIdentities.sid &&
    !identities.apiKeyId &&
    !identities.email &&
    routeEntry.category !== 'beacon' &&
    routeEntry.category !== 'oauth_callback' &&
    !routeEntry.failClosed &&
    !keepsMissingBotChallengeOnRouteLimit(routeKey),
  )
}
