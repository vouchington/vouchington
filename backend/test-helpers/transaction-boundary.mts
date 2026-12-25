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
import * as authenticationChallenges from '../services/authentication-challenges/index.mts'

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

/**
 * With `logoutAfterRead`, the login runs 2 seconds in the past until it reads the cutoff, then a
 * logout lands at that past second and the real clock returns. A login that reads the clock again
 * to date its credential gets a time after the logout. The clock never runs ahead, because `uuid`
 * v7 would keep issuing later ids in this process.
 */
export function observeLoginCutoff(userId: string, logoutAfterRead = false) {
  const key = getJwtUserRevokedBeforeKey(userId)
  const boundary = observeTransactionBoundary()
  const get = sessionValkeyClient.get
  const earlier = Date.now() - 2000
  const clock = logoutAfterRead ? vi.spyOn(Date, 'now').mockReturnValue(earlier) : undefined
  const spy = vi.spyOn(sessionValkeyClient, 'get').mockImplementation(async (...args) => {
    if (args[0] !== key) return get.call(sessionValkeyClient, ...args)
    boundary.sample()
    const value = await get.call(sessionValkeyClient, ...args)
    if (clock && boundary.observations.length === 1) {
      await revokeUserSessionsBefore(userId, Math.floor(earlier / 1000))
      clock.mockRestore()
    }
    return value
  })
  onTestFinished(() => {
    clock?.mockRestore()
    spy.mockRestore()
  })
  return boundary.observations
}

/** Samples open transactions when a DBSC challenge is consumed, then runs `beforeConsume`. */
export function observeDbscChallengeConsumption(beforeConsume?: () => Promise<void>) {
  const boundary = observeTransactionBoundary()
  const consume = authenticationChallenges.consumeAuthenticationChallenge
  const spy = vi
    .spyOn(authenticationChallenges, 'consumeAuthenticationChallenge')
    .mockImplementation(async (key, options) => {
      if (key.startsWith('dbsc:')) {
        boundary.sample()
        await beforeConsume?.()
      }
      return consume(key, options)
    })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return boundary.observations
}
