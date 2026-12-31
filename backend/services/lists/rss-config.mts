import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const LIST_RSS_ENTRY_LIMIT_MAX = 100

export const listRssConfig = new DynamicConfig({
  key: 'list-rss-config',
  fieldTypes: { entry_limit: 'number' },
  defaultFields: { entry_limit: LIST_RSS_ENTRY_LIMIT_MAX },
})

export function getListRssEntryLimit(): number {
  return getBoundedPositiveIntegerField(listRssConfig, 'entry_limit', {
    defaultValue: LIST_RSS_ENTRY_LIMIT_MAX,
    maxValue: LIST_RSS_ENTRY_LIMIT_MAX,
  })
}
