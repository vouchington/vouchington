import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import { readOriginalSessionAssurance } from '@services/jwt-session/assurance'
import {
  lockLoginCredentialAdmission,
  type VerifiedLoginFirstFactor,
} from '@services/oauth-accounts/login-admission'
import { getPrivateUserByAny } from '@services/users/get'
import createHttpError from 'http-errors'
import {
  createDeviceAndSessionTokens,
  getEnrichedSessionClaims,
  loadLoginContext,
  getSessionResponseUser,
  type DeviceClass,
  type DeviceContext,
} from '@services/jwt-session'
import { createLoginAttempt, userHasMfa } from '@services/mfa'
import type { PrivateUser } from '@services/users'

export type OAuthFlowResult =
  | {
      mfaRequired: false
      user: PrivateUser
      deviceToken: Awaited<ReturnType<typeof createDeviceAndSessionTokens>>['deviceToken']
      sessionToken: Awaited<ReturnType<typeof createDeviceAndSessionTokens>>['sessionToken']
    }
  | {
      mfaRequired: true
      loginAttemptId: string
    }

export async function createOAuthFlowResultForUser(options: {
  user: PrivateUser
  firstFactor: VerifiedLoginFirstFactor
  deviceId: string
  sessionId: string
  authenticatedSessionId?: string
  refreshAuthenticatedSession?: boolean
  deviceClass?: DeviceClass
  deviceContext?: DeviceContext
  loginAttemptId?: string
  authOrigin?: 'web' | 'native'
}): Promise<OAuthFlowResult> {
  const login = await loadLoginContext(options.user.id)
  const issued = await runWithTransaction(undefined, async query => {
    await lockLoginCredentialAdmission(options.user.id, options.firstFactor, query)
    const loaded = await getPrivateUserByAny(options.user.id, { query })
    if (!loaded) throw createHttpError(401, 'Sign-in account no longer exists')
    const original = options.authenticatedSessionId
      ? await readOriginalSessionAssurance(
          loaded.id,
          { sid: options.authenticatedSessionId, did: options.deviceId },
          { query },
        )
      : null
    if (!original && (await userHasMfa(loaded.id, { query }))) return null
    const claims = await getEnrichedSessionClaims(loaded, original ?? {}, login)
    return issuePreparedOAuthFlowResult({
      ...options,
      user: loaded,
      claims,
      query,
      revokedBefore: login.revokedBefore,
    })
  })
  return issued ?? createOAuthLoginAttempt(options)
}

type OAuthLoginOptions = {
  user: PrivateUser
  firstFactor: VerifiedLoginFirstFactor
  deviceId: string
  sessionId: string
  deviceClass?: DeviceClass
  loginAttemptId?: string
  authOrigin?: 'web' | 'native'
}

export async function prepareOAuthFlowResultForUser(options: OAuthLoginOptions) {
  const { user } = options
  if (await userHasMfa(user.id)) return createOAuthLoginAttempt(options)
  const claims = await getEnrichedSessionClaims(user)
  return { mfaRequired: false as const, user, claims, firstFactor: options.firstFactor }
}

async function createOAuthLoginAttempt(options: OAuthLoginOptions) {
  const loginAttemptId = await createLoginAttempt(
    {
      userId: options.user.id,
      firstFactor: options.firstFactor,
      deviceId: options.deviceId,
      sessionId: options.sessionId,
      deviceClass: options.deviceClass,
      authOrigin: options.authOrigin,
    },
    options.loginAttemptId ? { id: options.loginAttemptId } : undefined,
  )
  return { mfaRequired: true as const, loginAttemptId }
}

async function issuePreparedOAuthFlowResult(options: {
  user: PrivateUser
  revokedBefore: number | null
  claims: Awaited<ReturnType<typeof getEnrichedSessionClaims>>
  query: TransactionQuery
  deviceId: string
  authenticatedSessionId?: string
  refreshAuthenticatedSession?: boolean
  deviceClass?: DeviceClass
  deviceContext?: DeviceContext
  authOrigin?: 'web' | 'native'
}): Promise<Extract<OAuthFlowResult, { mfaRequired: false }>> {
  const tokens = await createDeviceAndSessionTokens({
    revokedBefore: options.revokedBefore,
    did: options.deviceId,
    sid: options.authenticatedSessionId,
    uid: options.user.id,
    eventType: options.refreshAuthenticatedSession ? 'refreshed_authenticated' : 'created',
    // A completed authorization can be observed concurrently before its first caller mints.
    // Both callers must converge on the exact durable SID and stored device credential.
    credentialReplay: options.authenticatedSessionId !== undefined,
    roles: options.user.roles,
    membershipPlan: options.claims?.membershipPlan,
    membershipExpiresAt: options.claims?.membershipExpiresAt,
    trustTier: options.claims?.trustTier,
    uiLocale: options.claims?.uiLocale,
    deviceClass: options.deviceClass,
    deviceContext: options.deviceContext,
    authOrigin: options.authOrigin,
    query: options.query,
  })

  return {
    mfaRequired: false,
    user: getSessionResponseUser(options.user, tokens.sessionToken.payload),
    deviceToken: tokens.deviceToken,
    sessionToken: tokens.sessionToken,
  }
}
