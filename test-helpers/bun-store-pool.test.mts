import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { runStoreBatches } from './bun-test/data-store-batches.mts'

describe('Bun store pool limits', () => {
  it.each([
    { shared: true, configured: undefined, expected: '10' },
    { shared: true, configured: '', expected: '10' },
    { shared: true, configured: '12', expected: '12' },
    { shared: false, configured: undefined, expected: undefined },
    { shared: false, configured: '12', expected: '12' },
  ])(
    'scopes the pool default to shared children (shared=$shared, configured=$configured)',
    async ({ shared, configured, expected }) => {
      using root = mkdtempDisposableSync(join(tmpdir(), 'store-pool-'))
      vi.stubEnv('PG_TEST_POOL_MAX', configured)
      try {
        const status = await runStoreBatches(
          root.path,
          ['backend/service.test.mts'],
          async (_, __, options) => {
            expect(options.env?.PG_TEST_POOL_MAX).toBe(expected)
            return { status: 7 }
          },
          2,
          shared,
        )
        expect(status).toBe(7)
        expect(process.env.PG_TEST_POOL_MAX).toBe(configured)
      } finally {
        vi.unstubAllEnvs()
      }
    },
  )
})
