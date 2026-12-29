import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runPlatformStats } from './bun-test/platform-stats-setup.mts'
import { platformStatsCacheUrls } from './vitest.platform-stats-cache-container.mts'

const cli = fileURLToPath(import.meta.resolve('./bun-test/platform-stats.mts'))
const platformStats = 'backend/api/v1/platform-stats/platform-stats.test.mts'

describe('Bun platform-stats diagnostic', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('lists all five project files without starting services', () => {
    const result = spawnSync('node', [cli, '--list'], { encoding: 'utf8' })
    expect(result.status).toBe(0)
    expect(result.stdout.trim().split('\n')).toEqual([
      'backend/api/route-authentication-budget.test.mts',
      'backend/api/route-member-budget.test.mts',
      'backend/api/route-staff-budget.test.mts',
      'backend/api/route-statement-budget.test.mts',
      platformStats,
    ])
  })

  it.each(['0', '1.5', '4'])('rejects worker count %s before service setup', workers => {
    const result = spawnSync('node', [cli, '--batch', 'reports', '--workers', workers], {
      encoding: 'utf8',
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Expected 1–3 platform-stats workers')
  })

  it('rejects several workers for the one job cache before service setup', () => {
    const result = spawnSync('node', [cli, '--batch', 'reports', '--workers', '2'], {
      encoding: 'utf8',
      env: { ...process.env, PLATFORM_STATS_VALKEY_URL: 'redis://127.0.0.1:6380' },
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('The job cache serves one worker')
  })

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

describe('platform-stats batch', () => {
  it('bounds concurrent files, isolates their caches and propagates failures after cleanup', async () => {
    const calls: string[] = []
    let active = 0
    let peak = 0
    let id = 0
    const urls = new Set<string | undefined>()
    const status = await runPlatformStats(
      ['one', 'two', 'three'],
      2,
      {
        async setup() {
          calls.push('setup')
        },
        async teardown() {
          calls.push('teardown')
        },
      },
      async () => {
        calls.push('emulators')
        return async () => {
          calls.push('stopped')
        }
      },
      async () => {
        peak = Math.max(peak, ++active)
        return {
          url: `redis://cache-${++id}`,
          close() {
            active--
          },
        }
      },
      async (file, env) => {
        urls.add(env.VALKEY_CACHE_URL)
        calls.push(file)
        return file === 'two' ? 3 : 0
      },
    )
    expect(status).toBe(3)
    expect(peak).toBe(2)
    expect(active).toBe(0)
    expect(urls).toEqual(new Set(['redis://cache-1', 'redis://cache-2', 'redis://cache-3']))
    expect(calls).toEqual(['setup', 'emulators', 'one', 'two', 'three', 'stopped', 'teardown'])
  })

  it('closes an in-flight cache before the emulators when a sibling cannot start', async () => {
    const calls: string[] = []
    let started = 0
    const pending = Promise.withResolvers<void>()
    const failure = new Error('private Valkey unavailable')
    const run = runPlatformStats(
      ['one', 'two', 'three'],
      2,
      {
        async setup() {},
        async teardown() {
          calls.push('stores')
        },
      },
      async () => async () => {
        calls.push('emulators')
      },
      async () => {
        if (++started === 2) {
          pending.resolve()
          throw failure
        }
        await pending.promise
        return {
          url: 'redis://private:6379',
          close() {
            calls.push('cache')
          },
        }
      },
      async file => {
        calls.push(file)
        return 0
      },
    )
    await expect(run).rejects.toBe(failure)
    expect(started).toBe(2)
    expect(calls).toEqual(['cache', 'emulators', 'stores'])
  })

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
      const run = () =>
        runPlatformStats(
          ['one'],
          1,
          stores,
          async () => async () => {},
          async () => ({
            url: 'redis://private:6379',
            close() {
              throw failure
            },
          }),
          async () => 0,
        )
      await expect(run()).rejects.toMatchObject({
        name: 'AggregateError',
        errors: [failure, teardownFailure],
        cause: failure,
      })
      expect(stores.teardown).toHaveBeenCalledTimes(1)
    },
  )
})
