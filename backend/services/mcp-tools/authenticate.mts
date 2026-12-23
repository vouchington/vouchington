import { validateApiKeyForMcpAudience } from '@services/api-keys/validate'
import {
  isOAuthAccessToken,
  validateOAuthAccessToken,
} from '@services/oauth-authorization-server/access-tokens'
import { isModerationStaff } from '@services/users'
import { getLoadedMembershipPlan } from '@services/users/loaded-membership-plan'
import { hasEveryScope, type ApiScope } from '@modules/scopes'
import { withoutMfaRequiredRoles } from '@modules/utils/mfa-required-roles'
import type { McpServerConfig } from './config.mts'
import { getMcpAdmissionUser, type McpAdmissionUser } from './admission-user.mts'

const BEARER_CREDENTIAL_PATTERN = /^Bearer +([A-Za-z0-9\-._~+/]+=*) *$/i

type McpVerifiedCredential =
  | {
      credential: 'api_key'
      oauthClientId: null
      apiKeyId: string
      rateLimitIdentity: { apiKeyId: string }
    }
  | {
      credential: 'oauth'
      oauthClientId: string
      oauthGrantId: string
      oauthClientRowId: string
      rateLimitIdentity: { userId: string }
    }

type McpBearerAuthentication =
  | { status: 'missing' }
  | { status: 'invalid' }
  | (McpVerifiedCredential & {
      status: 'authenticated'
      owner: McpAdmissionUser
      scopes: ApiScope[]
      // True when suspension permits this credential to reach per-tool authorization.
      suspended: boolean
    })

// One authenticator for every mounted MCP route. The token prefix picks the verifier, so an OAuth token is
// only checked against this route's resource. A route that does not accept API keys (the admin
// route) never looks a non-OAuth credential up, so a leaked or stale key is indistinguishable from
// any other unrecognized token.
//
// Site staff authority needs a second factor. Only the staff audiences (OAuth only) prove one, so
// every other credential acts without it.
export async function authenticateMcpBearer(
  authorization: string | undefined,
  config: McpServerConfig,
): Promise<McpBearerAuthentication> {
  const rawToken = authorization ? BEARER_CREDENTIAL_PATTERN.exec(authorization)?.[1] : undefined
  if (!rawToken) return { status: 'missing' }
  const verified = await verifyMcpBearerToken(rawToken, config)
  if (!verified) return { status: 'invalid' }
  // Suspension and plan are the authorization decision. The primary read keeps a replica
  // from serving a just-suspended owner or a plan that has already lapsed.
  const storedOwner = await getMcpAdmissionUser(verified.userId)
  const owner =
    storedOwner &&
    (config.audience === 'admin' || config.audience === 'legal'
      ? storedOwner
      : { ...storedOwner, roles: withoutMfaRequiredRoles(storedOwner.roles) })
  if (!owner) return { status: 'invalid' }
  // Suspension is decided here for OAuth and API keys, on every request. Access-token validation
  // and refresh rotation do not look at it. A new authorization still rejects a suspended user.
  const suspended = owner.is_suspended
  const plan = getLoadedMembershipPlan(owner)
  const paying = plan === 'plus' || plan === 'pro'
  const canReadMessages = hasEveryScope(verified.scopes, ['messages:read'])
  const suspendedAdminStaff = config.audience === 'admin' && isModerationStaff(owner)
  if (
    suspended &&
    !(suspendedAdminStaff || (config.audience === 'user' && (paying || canReadMessages)))
  )
    return { status: 'invalid' }
  return {
    status: 'authenticated',
    owner,
    scopes: verified.scopes,
    suspended,
    ...verified.credential,
  }
}

async function verifyMcpBearerToken(
  rawToken: string,
  config: McpServerConfig,
): Promise<{ credential: McpVerifiedCredential; scopes: ApiScope[]; userId: string } | null> {
  if (isOAuthAccessToken(rawToken)) {
    const principal = await validateOAuthAccessToken(rawToken, config.audience)
    if (!principal) return null
    return {
      credential: {
        credential: 'oauth',
        oauthClientId: principal.client_id,
        oauthGrantId: principal.grant_id,
        oauthClientRowId: principal.oauth_client_id,
        rateLimitIdentity: { userId: principal.user_id },
      },
      scopes: principal.scopes,
      userId: principal.user_id,
    }
  }
  if (!config.acceptsApiKeys) return null
  if (
    config.audience !== 'user' &&
    config.audience !== 'community_moderation' &&
    config.audience !== 'brand'
  )
    return null
  const { valid, apiKey } = await validateApiKeyForMcpAudience(rawToken, config.audience)
  if (!valid || !apiKey) return null
  return {
    credential: {
      credential: 'api_key',
      oauthClientId: null,
      apiKeyId: apiKey.id,
      rateLimitIdentity: { apiKeyId: apiKey.id },
    },
    scopes: apiKey.permissions,
    userId: apiKey.user_id,
  }
}
