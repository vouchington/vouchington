import { sessionValkeyClient } from '@data-stores/valkey/clients'
import { getJwtRevokedKey, admitLogoutCleanupScript } from '../services/jwt-session/constants.mts'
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

export function revokeAtSessionCheck(sid: string, check: number) {
  const key = getJwtRevokedKey(sid)
  const boundary = observeTransactionBoundary()
  const get = sessionValkeyClient.get
  const spy = vi.spyOn(sessionValkeyClient, 'get').mockImplementation(async (...args) => {
    if (args[0] !== key) return get.call(sessionValkeyClient, ...args)
    boundary.sample()
    return boundary.observations.length === check ? '1' : null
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
