import { acquireTestPostgresAdvisoryLock } from './postgres-advisory-lock.mts'

/**
 * Google's signing keys are one shared Valkey snapshot. Every test file that writes it holds this
 * reservation, so parallel files cannot replace each other's keys.
 */
export function reserveGoogleOidcTrustSnapshot() {
  return acquireTestPostgresAdvisoryLock({ namespace: 0x474f4944, key: 1, timeout: '25s' })
}
