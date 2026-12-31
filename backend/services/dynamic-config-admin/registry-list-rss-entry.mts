import { LIST_RSS_ENTRY_LIMIT_MAX, listRssConfig } from '@services/lists/rss-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const listRssRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'list-rss-config',
  label: 'List RSS',
  description: 'Bounds the number of entries returned in a public list RSS feed.',
  config: listRssConfig,
  access: { update_roles: ['developer'] },
  fields: {
    entry_limit: {
      description: 'Maximum list items returned by one list RSS response.',
      minValue: 1,
      maxValue: LIST_RSS_ENTRY_LIMIT_MAX,
      integer: true,
    },
  },
})
