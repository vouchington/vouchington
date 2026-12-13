import { vi } from 'vitest'
import type { Env } from '../../src/types.mts'

// Keep one ordered history across independent bindings so tests can verify quota order.
export function createRateLimitProbe() {
  const record = vi.fn<(key: string) => void>()
  function binding(success: boolean): NonNullable<Env['RATE_LIMITER_GET_HEAD']> {
    return {
      limit: async ({ key }) => {
        record(key)
        return { success }
      },
    }
  }
  return { binding, keys: () => record.mock.calls.map(([key]) => key) }
}
