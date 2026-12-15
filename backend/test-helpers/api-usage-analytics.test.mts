import fs from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { flush } from '@data-stores/analytics/backend-local'
import { trackApiUsage } from '../services/analytics/api-usage.mts'
import { startLocalAnalyticsForTest } from './api-usage-analytics.mts'

const usage = {
  surface: 'rest_anonymous',
  credential: 'anonymous',
  plan: 'free',
  scope_class: 'read',
  unit: 'request',
  units: 1,
  status_code: 200,
  quota_limit: 1,
  duration_ms: 1,
} as const

describe('startLocalAnalyticsForTest', () => {
  it('stops the local analytics directory from receiving a record emitted while it is being removed', async () => {
    const stop = await startLocalAnalyticsForTest('api-usage-analytics-stop-test-')
    const directory = process.env.ANALYTICS_LOCAL_DIR!

    // A late emitter fires as teardown starts, the way a response settlement does after its test.
    const stopping = stop()
    trackApiUsage(usage)
    await stopping
    // A record buffered for the removed directory would be appended here, recreating it.
    await flush()

    expect(fs.existsSync(directory)).toBe(false)
  })

  it('drains records from a server loaded before a module reset', async () => {
    vi.resetModules()
    const { startLocalAnalyticsForTest: start } = await import('./api-usage-analytics.mts')
    const stop = await start('api-usage-analytics-reset-test-')
    const directory = process.env.ANALYTICS_LOCAL_DIR!

    trackApiUsage(usage)
    const stopping = stop()
    trackApiUsage(usage)
    await stopping

    // Force the original emitter's pending timer to run now.
    await flush()
    expect(fs.existsSync(directory)).toBe(false)
  })
})
