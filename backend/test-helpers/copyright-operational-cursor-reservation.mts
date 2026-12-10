import { beforeEach } from 'vitest'
import { acquireTestPostgresAdvisoryLock } from './postgres-advisory-lock.mts'

/** Serialize tests that select from the shared operational-retention queues. */
export function useCopyrightOperationalCursorReservation(): void {
  beforeEach(async ({ onTestFinished }) => {
    const reservation = await acquireTestPostgresAdvisoryLock({
      namespace: 0x434f5059,
      key: 3628,
      timeout: '5s',
    })
    // Owned fixture cleanup runs first because Vitest calls finish hooks in reverse order.
    onTestFinished(async () => reservation.release())
  })
}
