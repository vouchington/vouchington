import { acquireTestPostgresAdvisoryLock } from './postgres-advisory-lock.mts'

/**
 * Google's signing keys are one shared Valkey snapshot. Every test file that writes it holds this
 * reservation, so parallel files cannot replace each other's keys. The wait ends before the 5 s
 * hook timeout, so a hook that gives up cannot leave an acquire behind that takes the lock later.
 */
export function reserveGoogleOidcTrustSnapshot() {
  return acquireTestPostgresAdvisoryLock({ namespace: 0x474f4944, key: 1, timeout: '4s' })
}
