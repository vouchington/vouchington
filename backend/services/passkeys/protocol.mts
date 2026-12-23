import { write, type TransactionQuery } from '@data-stores/psql'
import { createStringPasskeys } from '@vouchington/auth'
import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import onError from '@modules/on-error'
import { createPasskey } from './create.mts'
import { getAndDeleteChallenge, storeChallenge } from './challenges.mts'
import { getRpId, RP_NAME } from './config.mts'
import { getPasskeyByCredentialId, getPasskeyCredentialIdsByUserId } from './get.mts'
import type { PublicPasskey } from './types.mts'
import { updatePasskeyCounter } from './update.mts'

const discoverablePasskeyVerifyFailedRateLimiter = new RateLimiter({
  prefix: 'discoverable-passkey-verify-failed',
  ttlSeconds: 60,
})

type PasskeyReAuthScope = {
  currentUserId: string
  sessionId: string
  flowId: string
  passkeyId: string
}

export function createPasskeyProtocol(options: {
  expectedOrigin: string
  query?: TransactionQuery
  reAuth?: PasskeyReAuthScope
  /** Taken by the caller before its transaction, so Valkey never runs under the account lock. */
  reAuthChallenge?: string | null
}) {
  const scope = options.reAuth
  return createStringPasskeys<string, PublicPasskey, string>({
    rpId: getRpId(options.expectedOrigin),
    rpName: RP_NAME,
    challengeTtlSeconds: 300,
    timeoutMs: 60_000,
    state: {
      put: storeChallenge,
      consume: async key =>
        scope ? (options.reAuthChallenge ?? null) : getAndDeleteChallenge(key),
    },
    repository: {
      listCredentialIds: userId =>
        scope
          ? getPasskeyCredentialIdsByUserId(userId, { query: write, passkeyId: scope.passkeyId })
          : getPasskeyCredentialIdsByUserId(userId, { query: options.query }),
      findByCredentialId: credentialId =>
        getPasskeyByCredentialId(credentialId, {
          query: options.query,
          owner: scope && { currentUserId: scope.currentUserId, passkeyId: scope.passkeyId },
        }),
      /* v8 ignore next -- successful registration requires a real authenticator ceremony */
      create: ({ userId, registration, context }) =>
        createPasskey(userId, registration, context, { query: options.query }),
      updateCounter: (passkeyId, counter) =>
        updatePasskeyCounter(passkeyId, counter, { query: options.query }),
    },
    attestationType: 'none',
    authenticatorAttachment: null,
    supportedAlgorithmIDs: [-8, -7, -257],
    residentKey: 'preferred',
    keys: {
      registration: (userId, deviceId) => `passkey-reg:${userId}:${deviceId}`,
      authentication: (userId, deviceId) =>
        scope
          ? passkeyReAuthChallengeKey(userId, deviceId, scope)
          : `passkey-auth:${userId}:${deviceId}`,
      discoverableAuthentication: deviceId => `passkey-discoverable-auth:${deviceId}`,
    },
    failureLimiter: {
      reserve: async failure => {
        if (failure.mode !== 'discoverable') return true
        try {
          const result = await discoverablePasskeyVerifyFailedRateLimiter.addAndCheck(
            [failure.deviceId],
            7,
          )
          return !result.limited
        } catch (err) /* v8 ignore next 2 -- Valkey outage path fails open */ {
          onError(err instanceof Error ? err : new Error(String(err)))
          return true
        }
      },
    },
    userVerification: {
      registration: 'preferred',
      authentication: 'preferred',
      discoverableAuthentication: 'required',
    },
  })
}

export function passkeyReAuthChallengeKey(
  userId: string,
  deviceId: string,
  scope: Pick<PasskeyReAuthScope, 'sessionId' | 'flowId' | 'passkeyId'>,
): string {
  return `passkey-reauth:${userId}:${scope.sessionId}:${deviceId}:${scope.flowId}:${scope.passkeyId}`
}
