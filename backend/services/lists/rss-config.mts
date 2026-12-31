import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const DEFAULT_ENTRIES = 100
export const LIST_RSS_ENTRY_LIMIT_MAX = 200

export const listRssConfig = new DynamicConfig({
  key: 'list-rss-config',
  fieldTypes: { entry_limit: 'number' },
  defaultFields: { entry_limit: DEFAULT_ENTRIES },
})

export function getListRssEntryLimit(): number {
  return getBoundedPositiveIntegerField(listRssConfig, 'entry_limit', {
    defaultValue: DEFAULT_ENTRIES,
    maxValue: LIST_RSS_ENTRY_LIMIT_MAX,
  })
}
