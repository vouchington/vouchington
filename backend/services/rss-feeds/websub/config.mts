import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const DEFAULTS = {
  is_enabled: false,
  lease_seconds: 10 * 24 * 60 * 60,
  sweep_batch_size: 100,
  delivery_fetch_min_interval_ms: 10_000,
  callback_requests_per_ip_per_minute: 1_200,
}

export type WebsubNumberField = Exclude<keyof typeof DEFAULTS, 'is_enabled'>

export const WEBSUB_MAX_VALUES: Record<WebsubNumberField, number> = {
  lease_seconds: 30 * 24 * 60 * 60,
  sweep_batch_size: 1_000,
  delivery_fetch_min_interval_ms: 60 * 60_000,
  callback_requests_per_ip_per_minute: 100_000,
}

export const rssFeedWebsubConfig = new DynamicConfig({
  key: 'rss-feed-websub-config',
  fieldTypes: {
    is_enabled: 'boolean',
    lease_seconds: 'number',
    sweep_batch_size: 'number',
    delivery_fetch_min_interval_ms: 'number',
    callback_requests_per_ip_per_minute: 'number',
  },
  defaultFields: DEFAULTS,
})

export function isWebsubEnabled(): boolean {
  return rssFeedWebsubConfig.getFields().is_enabled === true
}

export function getWebsubNumber(field: WebsubNumberField): number {
  return getBoundedPositiveIntegerField(rssFeedWebsubConfig, field, {
    defaultValue: DEFAULTS[field],
    maxValue: WEBSUB_MAX_VALUES[field],
  })
}
