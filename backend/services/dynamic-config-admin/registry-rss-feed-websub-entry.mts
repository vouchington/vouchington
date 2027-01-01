import {
  WEBSUB_MAX_VALUES,
  rssFeedWebsubConfig,
  type WebsubNumberField,
} from '@services/rss-feeds/websub/config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'

export const rssFeedWebsubRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'rss-feed-websub-config',
  label: 'RSS Feed WebSub',
  description: 'Push updates from WebSub hubs for crawled RSS feeds.',
  config: rssFeedWebsubConfig,
  access: { update_roles: ['developer'] },
  fields: {
    is_enabled: {
      description:
        'Subscribe to the hubs that feeds advertise and fetch a feed when its hub says it changed. When off, deliveries are acknowledged and ignored, and polling continues.',
    },
    lease_seconds: websubField('Subscription lease to request, in seconds.', 'lease_seconds'),
    sweep_batch_size: websubField(
      'Maximum subscription requests and renewals queued per run.',
      'sweep_batch_size',
    ),
    delivery_fetch_min_interval_ms: websubField(
      'A delivery is skipped when the feed was fetched within this many milliseconds.',
      'delivery_fetch_min_interval_ms',
    ),
    callback_requests_per_ip_per_minute: websubField(
      'Hub callback requests accepted per client network in one minute.',
      'callback_requests_per_ip_per_minute',
    ),
  },
})

function websubField(description: string, key: WebsubNumberField) {
  return { description, minValue: 1, maxValue: WEBSUB_MAX_VALUES[key], integer: true }
}
