import { AsyncLocalStorage } from 'node:async_hooks'
import { vi } from 'vitest'

const RealDate = Date
// Carry the originating test through reservations and reports, even after another
// test has acquired the fixture. Reserved-day tests also use this helper on their own.
export const classifierClockOwner = new AsyncLocalStorage<AbortSignal>()
const reservedUsageDay = new AbortController().signal
let switching: AbortSignal | undefined

/**
 * AI-usage tests reserve a synthetic day in years 8000–9000. Classifier admission and reports
 * compare UUIDv7 receipts from PostgreSQL's real clock with the application clock, so keep those
 * operations on the real clock while leaving the reserved usage day in place for billing writes.
 * Only serial reservation and read-only report calls may use this global clock switch.
 */
export async function withRealClassifierClock<T>(fn: () => Promise<T>): Promise<T> {
  const owner = classifierClockOwner.getStore() ?? reservedUsageDay
  owner.throwIfAborted()
  if (switching && !switching.aborted)
    throw new Error('Concurrent classifier test clock switch is unsafe')
  if (Date === RealDate) return fn()
  const reservedDay = new Date()
  vi.setSystemTime(new RealDate())
  switching = owner
  try {
    return await fn()
  } finally {
    if (switching === owner) switching = undefined
    if (!owner.aborted) vi.setSystemTime(reservedDay)
  }
}
