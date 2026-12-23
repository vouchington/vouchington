import { assertProviderReAuthNonce } from '@services/oauth-accounts/reauthentication'
import { beginTransaction } from '@data-stores/psql'
import { createReAuthToken } from '@services/mfa/re-auth'
import { lockLiveAccountSession } from '@services/mfa/active-account-session'
import { verifyAppleIdentityToken } from '@services/oauth-apple'
import { verifyGoogleCredential } from '@services/oauth-google'
import createHttpError from 'http-errors'
import { v7 as uuidv7 } from 'uuid'
import { getConfiguredOAuthProviders } from '@services/oauth-accounts/configuration'
import { APPLE_CLIENT_ID, APPLE_NATIVE_CLIENT_IDS, readGoogleClientId } from '@voucha/config'
import {
  consumeProviderReAuthChallenge,
  createProviderReAuthChallenge,
  readLinkedProviderReAuthSubject,
  readProviderReAuthChallenge,
  type ProviderReAuthIdentity,
} from './provider-reauth-challenge.mts'

type SdkProvider = 'apple' | 'google'
type SdkReAuthIdentity = Omit<ProviderReAuthIdentity, 'provider'> & { provider: SdkProvider }

export function assertSdkReAuthProvider(value: string | undefined): SdkProvider {
  if (value === 'apple' || value === 'google') return value
  throw createHttpError(404, 'Provider assertion is unavailable')
}

export async function beginSdkProviderReAuth(
  currentUserId: string,
  options: { provider: SdkProvider; deviceId: string; sessionId: string },
): Promise<{ flow_id: string; nonce: string; expires_at: string }> {
  if (!getConfiguredOAuthProviders().includes(options.provider)) {
    throw createHttpError(404, 'Provider reauthentication is unavailable')
  }
  const flowId = uuidv7()
  const { nonce, expiresAt } = await createProviderReAuthChallenge({
    ...options,
    userId: currentUserId,
    flowId,
  })
  return { flow_id: flowId, nonce, expires_at: expiresAt.toISOString() }
}

/** Signature verification establishes provider identity; no account or login is created here. */
export async function completeSdkProviderReAuth(
  currentUserId: string,
  options: Omit<SdkReAuthIdentity, 'userId'> & { credential: string },
): Promise<string> {
  const { provider, deviceId, sessionId, flowId } = options
  const identity: SdkReAuthIdentity = {
    provider,
    deviceId,
    sessionId,
    flowId,
    userId: currentUserId,
  }
  const context = await readProviderReAuthChallenge(identity)
  const claims =
    options.provider === 'apple'
      ? await verifyAppleIdentityToken(options.credential)
      : await verifyGoogleCredential(options.credential)
  const acceptedAudiences =
    provider === 'apple'
      ? [APPLE_CLIENT_ID, ...APPLE_NATIVE_CLIENT_IDS].filter(Boolean)
      : [readGoogleClientId()].filter(Boolean)
  if (
    typeof claims.aud !== 'string' ||
    !acceptedAudiences.includes(claims.aud) ||
    claims.exp <= Math.floor(Date.now() / 1000)
  ) {
    throw createHttpError(401, 'Provider assertion is not fresh for this application')
  }
  assertProviderReAuthNonce(context, claims.nonce)
  if (typeof claims.sub !== 'string' || claims.sub !== context.providerUserId) {
    throw createHttpError(403, 'Provider account does not match the linked account')
  }
  return completeVerifiedSdkProviderReAuth(identity, context.providerUserId)
}

async function completeVerifiedSdkProviderReAuth(
  identity: SdkReAuthIdentity,
  verifiedProviderUserId: string,
): Promise<string> {
  // Consumed before the transaction, so Valkey never runs under the account lock. If a check below
  // fails, the challenge is spent and the member starts again.
  await consumeProviderReAuthChallenge(identity)
  await using query = await beginTransaction()
  await lockLiveAccountSession(
    identity.userId,
    { sid: identity.sessionId, did: identity.deviceId },
    query,
  )
  const linkedSubject = await readLinkedProviderReAuthSubject(
    identity.userId,
    identity.provider,
    query,
  )
  if (linkedSubject !== verifiedProviderUserId) {
    throw createHttpError(403, 'Linked provider account changed during reauthentication')
  }
  const token = await createReAuthToken(
    identity.userId,
    { sid: identity.sessionId, did: identity.deviceId },
    query,
  )
  await query.commit()
  return token
}
