import { listFeedConfig } from '@services/lists/feed-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const listFeedRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'list-feed-config',
  label: 'Followed lists',
  description: 'Bounds the recent additions considered for the Lists tab.',
  config: listFeedConfig,
  access: { update_roles: ['developer'] },
  fields: {
    max_feed_candidates: {
      description: 'Newest list additions considered before duplicate and visibility checks.',
      minValue: 1,
      maxValue: 500,
      integer: true,
    },
  },
})
