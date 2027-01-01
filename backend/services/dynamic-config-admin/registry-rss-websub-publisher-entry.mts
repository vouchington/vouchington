import {
  WEBSUB_PING_WINDOW_MAX_SECONDS,
  rssWebsubPublisherConfig,
} from '@services/rss-xml/websub/config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import { validateRssWebsubPublisherConfig } from './product-config-validators.mts'

export const rssWebsubPublisherRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'rss-websub-publisher-config',
  label: 'RSS WebSub Publisher',
  description: 'Push updates of our own RSS feeds to subscribers through a WebSub hub.',
  config: rssWebsubPublisherConfig,
  validate: validateRssWebsubPublisherConfig,
  access: { update_roles: ['developer'] },
  fields: {
    is_enabled: {
      description:
        'Name the hub in our post and news feeds, and tell it when they change. When off, feeds name no hub and nothing is sent.',
    },
    hub_url: {
      description:
        'HTTPS address of the hub. After a change, people subscribed through the old hub get nothing until they subscribe again.',
    },
    ping_window_seconds: {
      description: 'Changes to one feed within this many seconds are sent to the hub as one.',
      minValue: 1,
      maxValue: WEBSUB_PING_WINDOW_MAX_SECONDS,
      integer: true,
    },
  },
})
