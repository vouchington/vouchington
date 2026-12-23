import type { TransactionQuery } from '@data-stores/psql'
import { createStringPasskeys } from '@vouchington/auth'
import {
  consumeAuthenticationChallenge,
  putAuthenticationChallenge,
} from '@services/authentication-challenges'
import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import onError from '@modules/on-error'
import { createPasskey } from './create.mts'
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
}) {
  const scope = options.reAuth
  if (scope && !options.query)
    throw new Error('Passkey reauthentication requires its actor transaction')
  return createStringPasskeys<string, PublicPasskey, string>({
    rpId: getRpId(options.expectedOrigin),
    rpName: RP_NAME,
    challengeTtlSeconds: 300,
    timeoutMs: 60_000,
    state: {
      put: (key, challenge, ttlSeconds) =>
        putAuthenticationChallenge(key, challenge, ttlSeconds, { query: options.query }),
      consume: key => consumeAuthenticationChallenge(key, { query: options.query }),
    },
    repository: {
      listCredentialIds: userId =>
        getPasskeyCredentialIdsByUserId(userId, {
          query: options.query,
          ...(scope && { passkeyId: scope.passkeyId }),
        }),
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
          ? `passkey-reauth:${userId}:${scope.sessionId}:${deviceId}:${scope.flowId}:${scope.passkeyId}`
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
