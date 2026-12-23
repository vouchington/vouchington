import { getUserSessionsRevokedBefore } from './session-revocation-keys.mts'
import type { SessionTokenPayload } from './types.mts'
import { sessionReloginRequired } from './device-authority.mts'
import { filterSessionRoles } from './assurance.mts'
import { getUserRateLimitContext } from '@services/user-rate-limits/context'
import { computeTrustTier } from '@services/user-rate-limits/trust-tier'
import type { PrivateUser } from '@voucha/types/entities/user'

export type EnrichedSessionClaims = {
  roles: readonly string[]
  membershipPlan: string | null
  membershipExpiresAt: Date | null
  trustTier: number
  suspended: boolean
  uiLocale: string | null
}

// Only preload cache inputs. Roles and account state come from the admitted user.
export async function loadLoginContext(userId: string) {
  const [context, revokedBefore] = await Promise.all([
    getUserRateLimitContext(userId),
    getUserSessionsRevokedBefore(userId),
  ])
  return { context, revokedBefore }
}

// Accepts an already-fetched user instead of a bare userId so this service never depends on
// @services/users (that dependency would recreate a users<->jwt-session workspace cycle).
// Callers that only hold a userId must fetch the user themselves before calling this.
export async function getEnrichedSessionClaims(
  user: PrivateUser,
  assurance: { mfaVerifiedAt?: number } = {},
  login?: Awaited<ReturnType<typeof loadLoginContext>>,
): Promise<EnrichedSessionClaims> {
  const context = login?.context ?? (await getUserRateLimitContext(user.id))
  const roles = filterSessionRoles(user.roles, assurance.mfaVerifiedAt)
  const trustTier = computeTrustTier({ ...user, roles }, context)

  return {
    roles,
    membershipPlan: context.membershipPlan,
    membershipExpiresAt: context.membershipExpiresAt ?? null,
    trustTier,
    suspended: !!user.suspended_at,
    uiLocale: user.ui_locale ?? null,
  }
}

/**
 * Request caches carry the same original proof as the strictly paired signed credentials.
 * `staff_mfa_required` tells clients that the account holds a role this session cannot use.
 */
export function getSessionAuthorizedUser(
  user: PrivateUser,
  assurance: { mfaVerifiedAt?: number },
): PrivateUser {
  const roles = filterSessionRoles(user.roles, assurance.mfaVerifiedAt)
  return {
    ...user,
    roles,
    ...(roles.length < user.roles.length && { staff_mfa_required: true }),
  }
}

/** Acting-user responses describe exactly the authority of the newly issued signed access token. */
export function getSessionResponseUser(
  user: PrivateUser,
  session: Pick<SessionTokenPayload, 'uid' | 'rol' | 'mfa_at'>,
): PrivateUser {
  if (session.uid !== user.id) throw sessionReloginRequired()
  return {
    ...getSessionAuthorizedUser(user, { mfaVerifiedAt: session.mfa_at }),
    roles: filterSessionRoles(session.rol ?? [], session.mfa_at),
  }
}
