import {
  RSS_MAX_REQUESTS,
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
    requests_per_minute: {
      description:
        'Requests per route and identity or network for posts, news and shares, even when publishing is off.',
      minValue: 1,
      maxValue: RSS_MAX_REQUESTS.requests_per_minute,
      integer: true,
    },
    published_requests_per_minute: {
      description:
        'Separate anonymous requests per network and route for exact published feed URLs while publishing is on.',
      minValue: 1,
      maxValue: RSS_MAX_REQUESTS.published_requests_per_minute,
      integer: true,
    },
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
