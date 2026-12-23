import { sessionValkeyClient } from '@data-stores/valkey/clients'
import { revokeUserSessionsBefore } from '../services/jwt-session/session-revocation-keys.mts'
import {
  getJwtUserRevokedBeforeKey,
  getJwtRevokedKey,
  admitLogoutCleanupScript,
} from '../services/jwt-session/constants.mts'
import { writePool, type PoolClient } from '@data-stores/psql'
import { onTestFinished, vi } from 'vitest'
import * as rateLimits from '../services/user-rate-limits/context.mts'

// Observe the real pg clients acquired by this test worker, including transactions
// started inside runWithTransaction. Sample at the provider call, before it resolves.
export function observeTransactionBoundary() {
  const clients = new Set<PoolClient>()
  function acquire(client: PoolClient) {
    clients.add(client)
  }
  writePool.on('acquire', acquire)
  onTestFinished(() => {
    writePool.off('acquire', acquire)
  })
  const observations: boolean[] = []
  return {
    sample() {
      observations.push([...clients].some(client => client.getTransactionStatus() === 'T'))
    },
    observations,
  }
}

export function observeLoginClaims(userId: string) {
  const boundary = observeTransactionBoundary()
  const load = rateLimits.getUserRateLimitContext
  const spy = vi.spyOn(rateLimits, 'getUserRateLimitContext').mockImplementation(id => {
    if (id === userId) boundary.sample()
    return load(id)
  })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return boundary.observations
}

export function observeLogoutAdmission() {
  const boundary = observeTransactionBoundary()
  const invoke = sessionValkeyClient.invokeScript
  const spy = vi.spyOn(sessionValkeyClient, 'invokeScript').mockImplementation((...args) => {
    if (args[0] === admitLogoutCleanupScript) boundary.sample()
    return invoke.call(sessionValkeyClient, ...args)
  })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return boundary.observations
}

export function revokeAtSessionCheck(sid: string) {
  const key = getJwtRevokedKey(sid)
  const boundary = observeTransactionBoundary()
  const get = sessionValkeyClient.get
  const spy = vi.spyOn(sessionValkeyClient, 'get').mockImplementation(async (...args) => {
    if (args[0] !== key) return get.call(sessionValkeyClient, ...args)
    boundary.sample()
    return '1'
  })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return boundary.observations
}

export function observeLoginAttemptWrites() {
  const boundary = observeTransactionBoundary()
  const set = sessionValkeyClient.set
  const spy = vi.spyOn(sessionValkeyClient, 'set').mockImplementation((...args) => {
    if (String(args[0]).startsWith('mfa-login-attempt:')) boundary.sample()
    return set.call(sessionValkeyClient, ...args)
  })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return boundary.observations
}

export function observeLoginCutoff(userId: string, logoutAfterRead = false) {
  const key = getJwtUserRevokedBeforeKey(userId)
  const boundary = observeTransactionBoundary()
  const get = sessionValkeyClient.get
  const spy = vi.spyOn(sessionValkeyClient, 'get').mockImplementation(async (...args) => {
    if (args[0] !== key) return get.call(sessionValkeyClient, ...args)
    boundary.sample()
    const value = await get.call(sessionValkeyClient, ...args)
    if (logoutAfterRead && boundary.observations.length === 1) {
      await revokeUserSessionsBefore(userId)
      const later = Date.now() + 2000
      const clock = vi.spyOn(Date, 'now').mockReturnValue(later)
      onTestFinished(() => {
        clock.mockRestore()
      })
    }
    return value
  })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return boundary.observations
}

/** Samples open transactions when a DBSC challenge is consumed, then runs `beforeConsume`. */
export function observeDbscChallengeConsumption(beforeConsume?: () => Promise<void>) {
  return observeConsumption('voucha:dbsc-challenge:', beforeConsume)
}

/** Samples open transactions when a provider reauthentication challenge is consumed. */
export function observeProviderChallengeConsumption() {
  return observeConsumption('oauth-provider-reauth:')
}

/** Samples open transactions when a passkey reauthentication challenge is consumed. */
export function observePasskeyChallengeConsumption() {
  return observeConsumption('passkey-challenge:passkey-reauth:')
}

function observeConsumption(keyPrefix: string, beforeConsume?: () => Promise<void>) {
  const boundary = observeTransactionBoundary()
  const customCommand = sessionValkeyClient.customCommand
  const spy = vi.spyOn(sessionValkeyClient, 'customCommand').mockImplementation(async (...args) => {
    const [command, key] = args[0]
    if (command === 'GETDEL' && String(key).startsWith(keyPrefix)) {
      boundary.sample()
      await beforeConsume?.()
    }
    return customCommand.call(sessionValkeyClient, ...args)
  })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return boundary.observations
}

/** Samples open transactions when a provider challenge is stored; `failure` rejects the write. */
export function observeProviderChallengeStorage(failure?: Error) {
  return observeStorage('oauth-provider-reauth:', failure)
}

/** Samples open transactions when a passkey reauthentication challenge is stored. */
export function observePasskeyChallengeStorage() {
  return observeStorage('passkey-challenge:passkey-reauth:')
}

function observeStorage(keyPrefix: string, failure?: Error) {
  const boundary = observeTransactionBoundary()
  const set = sessionValkeyClient.set
  const spy = vi.spyOn(sessionValkeyClient, 'set').mockImplementation(async (...args) => {
    if (!String(args[0]).startsWith(keyPrefix)) return set.call(sessionValkeyClient, ...args)
    boundary.sample()
    if (failure) throw failure
    return set.call(sessionValkeyClient, ...args)
  })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return boundary.observations
}
