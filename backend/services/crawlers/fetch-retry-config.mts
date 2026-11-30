import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const FETCH_RETRY_INTERVAL_DEFAULT_MS = 60 * 60_000
export const FETCH_RETRY_INTERVAL_MIN_MS = 1
export const FETCH_RETRY_INTERVAL_MAX_MS = 7 * 24 * 60 * 60_000

/** Shared retry wait for failed URL crawls and failed/skipped RSS feeds. */
export const fetchRetryConfig = new DynamicConfig({
  key: 'fetch-retry-config',
  fieldTypes: { retry_interval_ms: 'number' },
  defaultFields: { retry_interval_ms: FETCH_RETRY_INTERVAL_DEFAULT_MS },
})

export function getFetchRetryIntervalMs(): number {
  return getBoundedPositiveIntegerField(fetchRetryConfig, 'retry_interval_ms', {
    defaultValue: FETCH_RETRY_INTERVAL_DEFAULT_MS,
    maxValue: FETCH_RETRY_INTERVAL_MAX_MS,
  })
}
