import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const DEFAULT_ENTRIES = 100
const DEFAULT_PER_LIST = 3
const DEFAULT_PER_CLIENT = 60
export const LIST_RSS_PER_LIST_MAX = 60
export const LIST_RSS_PER_CLIENT_MAX = 600
export const LIST_RSS_ENTRY_LIMIT_MAX = 200

export const listRssConfig = new DynamicConfig({
  key: 'list-rss-config',
  fieldTypes: {
    entry_limit: 'number',
    requests_per_list_per_minute: 'number',
    requests_per_client_per_minute: 'number',
  },
  defaultFields: {
    entry_limit: DEFAULT_ENTRIES,
    requests_per_list_per_minute: DEFAULT_PER_LIST,
    requests_per_client_per_minute: DEFAULT_PER_CLIENT,
  },
})

export function getListRssRateLimits() {
  return {
    perList: getBoundedPositiveIntegerField(listRssConfig, 'requests_per_list_per_minute', {
      defaultValue: DEFAULT_PER_LIST,
      maxValue: LIST_RSS_PER_LIST_MAX,
    }),
    perClient: getBoundedPositiveIntegerField(listRssConfig, 'requests_per_client_per_minute', {
      defaultValue: DEFAULT_PER_CLIENT,
      maxValue: LIST_RSS_PER_CLIENT_MAX,
    }),
  }
}

export function getListRssEntryLimit(): number {
  return getBoundedPositiveIntegerField(listRssConfig, 'entry_limit', {
    defaultValue: DEFAULT_ENTRIES,
    maxValue: LIST_RSS_ENTRY_LIMIT_MAX,
  })
}
