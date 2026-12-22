import { vi } from 'vitest'
import { SHARED_READ_TTL_MS } from '@/lib/shared-read'

let clock = Date.now()

/**
 * Expires every shared read in this process by moving the faked date past the TTL, so the next
 * call reads again. Pair it with `vi.useRealTimers()` after each test.
 */
export function expireSharedReads(): void {
  clock = Math.max(clock, Date.now()) + SHARED_READ_TTL_MS
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(clock)
}
