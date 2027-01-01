import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const DEFAULTS = {
  is_enabled: false,
  hub_url: 'https://pubsubhubbub.appspot.com/',
  ping_window_seconds: 60,
}

export const WEBSUB_PING_WINDOW_MAX_SECONDS = 60 * 60

export const rssWebsubPublisherConfig = new DynamicConfig({
  key: 'rss-websub-publisher-config',
  fieldTypes: { is_enabled: 'boolean', hub_url: 'string', ping_window_seconds: 'number' },
  defaultFields: DEFAULTS,
})

/** The hub our feeds name, or null while publishing is off. */
export function getPublisherHubUrl(): string | null {
  const fields = rssWebsubPublisherConfig.getFields()
  return fields.is_enabled === true ? String(fields.hub_url) : null
}

export function getPingWindowSeconds(): number {
  return getBoundedPositiveIntegerField(rssWebsubPublisherConfig, 'ping_window_seconds', {
    defaultValue: DEFAULTS.ping_window_seconds,
    maxValue: WEBSUB_PING_WINDOW_MAX_SECONDS,
  })
}
