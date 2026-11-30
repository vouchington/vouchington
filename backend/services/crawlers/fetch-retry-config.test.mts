import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  FETCH_RETRY_INTERVAL_DEFAULT_MS,
  FETCH_RETRY_INTERVAL_MAX_MS,
  fetchRetryConfig,
  getFetchRetryIntervalMs,
} from './fetch-retry-config.mts'

describe('fetch-retry-config', () => {
  beforeAll(async () => {
    await fetchRetryConfig.waitForInitialization()
  })

  afterAll(async () => {
    await fetchRetryConfig.close()
  })

  it('returns 1 hour by default', () => {
    expect(getFetchRetryIntervalMs()).toBe(FETCH_RETRY_INTERVAL_DEFAULT_MS)
  })

  it('returns overridden value when valid', () => {
    const restore = overrideDynamicConfigFieldsForTest(fetchRetryConfig, {
      retry_interval_ms: 15 * 60_000,
    })
    try {
      expect(getFetchRetryIntervalMs()).toBe(15 * 60_000)
    } finally {
      restore()
    }
  })

  it('falls back to default when retry_interval_ms is invalid or above max', () => {
    const restoreLow = overrideDynamicConfigFieldsForTest(fetchRetryConfig, {
      retry_interval_ms: 0,
    })
    try {
      expect(getFetchRetryIntervalMs()).toBe(FETCH_RETRY_INTERVAL_DEFAULT_MS)
    } finally {
      restoreLow()
    }
    const restoreHigh = overrideDynamicConfigFieldsForTest(fetchRetryConfig, {
      retry_interval_ms: FETCH_RETRY_INTERVAL_MAX_MS + 1,
    })
    try {
      expect(getFetchRetryIntervalMs()).toBe(FETCH_RETRY_INTERVAL_DEFAULT_MS)
    } finally {
      restoreHigh()
    }
  })
})
