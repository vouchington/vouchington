import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setupPlatformStats } from './bun-test/platform-stats-setup.mts'
import { platformStatsCacheUrls } from './vitest.platform-stats-cache-container.mts'

const cli = fileURLToPath(import.meta.resolve('./bun-test/platform-stats.mts'))
const platformStats = 'backend/api/v1/platform-stats/platform-stats.test.mts'

describe('Bun platform-stats diagnostic', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    { files: [] },
    { files: ['backend/api/other.test.mts'] },
    { files: [platformStats, 'backend/api/route-member-budget.test.mts'] },
  ])('rejects an invalid selection before service setup ($files)', ({ files }) => {
    const result = spawnSync('node', [cli, ...files], { encoding: 'utf8' })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Expected exactly one backend-platform-stats-cache test file')
  })

  it('keeps implicit rate limiter and Bloom traffic on the original cache', () => {
    vi.stubEnv('VALKEY_CACHE_URL', 'redis://shared:6379')
    vi.stubEnv('VALKEY_RATE_LIMITER_URL', undefined)
    vi.stubEnv('VALKEY_BLOOM_URL', undefined)
    expect(platformStatsCacheUrls('redis://private:6379')).toEqual({
      VALKEY_CACHE_URL: 'redis://private:6379',
      VALKEY_RATE_LIMITER_URL: 'redis://shared:6379',
      VALKEY_BLOOM_URL: 'redis://shared:6379',
    })
    expect(process.env.VALKEY_CACHE_URL).toBe('redis://shared:6379')
  })

  it('uses the shared Valkey endpoint when no cache override exists', () => {
    vi.stubEnv('VALKEY_URL', 'redis://primary:6379')
    vi.stubEnv('VALKEY_CACHE_URL', undefined)
    vi.stubEnv('VALKEY_RATE_LIMITER_URL', undefined)
    vi.stubEnv('VALKEY_BLOOM_URL', undefined)
    expect(platformStatsCacheUrls('redis://private:6379')).toEqual({
      VALKEY_CACHE_URL: 'redis://private:6379',
      VALKEY_RATE_LIMITER_URL: 'redis://primary:6379',
      VALKEY_BLOOM_URL: 'redis://primary:6379',
    })
  })

  it('retains explicit endpoints when the private child starts', () => {
    vi.stubEnv('VALKEY_RATE_LIMITER_URL', 'redis://limiter:6379')
    vi.stubEnv('VALKEY_BLOOM_URL', 'redis://bloom:6379')
    expect(platformStatsCacheUrls('redis://private:6379')).toEqual({
      VALKEY_CACHE_URL: 'redis://private:6379',
      VALKEY_RATE_LIMITER_URL: 'redis://limiter:6379',
      VALKEY_BLOOM_URL: 'redis://bloom:6379',
    })
  })
})

describe('platform-stats cleanup failures', () => {
  it.each(['setup', 'cache removal'] as const)(
    'retains both %s and teardown errors',
    async phase => {
      const failure = new Error(phase)
      const teardownFailure = new Error('store teardown')
      const stores = {
        async setup() {
          if (phase === 'setup') throw failure
        },
        teardown: vi.fn<() => Promise<void>>(async () => {
          throw teardownFailure
        }),
      }
      const run = async () => {
        const close = await setupPlatformStats({}, stores, async () => ({
          url: 'redis://private:6379',
          close() {
            throw failure
          },
        }))
        await close()
      }
      await expect(run()).rejects.toMatchObject({
        name: 'AggregateError',
        errors: [failure, teardownFailure],
        cause: failure,
      })
      expect(stores.teardown).toHaveBeenCalledTimes(1)
    },
  )
})
