import {
  LIST_RSS_ENTRY_LIMIT_MAX,
  LIST_RSS_PER_CLIENT_MAX,
  LIST_RSS_PER_LIST_MAX,
  listRssConfig,
} from '@services/lists/rss-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const listRssRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'list-rss-config',
  label: 'List RSS',
  description: 'Bounds public list RSS requests and entries per response.',
  config: listRssConfig,
  access: { update_roles: ['developer'] },
  fields: {
    requests_per_list_per_minute: {
      description: 'Requests per client network for each individual list in one minute.',
      minValue: 1,
      maxValue: LIST_RSS_PER_LIST_MAX,
      integer: true,
    },
    requests_per_client_per_minute: {
      description:
        'Total requests per client network across all list feeds in one minute, including missing lists.',
      minValue: 1,
      maxValue: LIST_RSS_PER_CLIENT_MAX,
      integer: true,
    },
    entry_limit: {
      description: 'Maximum list items returned by one list RSS response.',
      minValue: 1,
      maxValue: LIST_RSS_ENTRY_LIMIT_MAX,
      integer: true,
    },
  },
})
