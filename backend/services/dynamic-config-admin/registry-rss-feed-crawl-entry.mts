import {
  RSS_FEED_CRAWL_MAX_VALUES,
  RSS_FEED_CRAWL_MIN_VALUES,
  rssFeedCrawlConfig,
} from '@services/rss-feeds/crawl-config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import { validateRssFeedCrawlConfig } from './product-config-validators.mts'

export const rssFeedCrawlRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'rss-feed-crawl-config',
  label: 'RSS Feed Crawl',
  description: 'Tiered RSS feed crawl scheduling controls.',
  config: rssFeedCrawlConfig,
  access: { update_roles: ['developer'] },
  fields: {
    should_ignore_robots_txt: {
      description:
        'Ignore robots.txt allow/disallow rules for all RSS feed fetches. Operator kill-switch; hard-blocks (blocked/crawlable=FALSE/blacklists) still apply.',
    },
    tier1_sla_ms: rssFeedCrawlField('Tier 1 fetch SLA in milliseconds.', 'tier1_sla_ms'),
    tier2_sla_ms: rssFeedCrawlField('Tier 2 fetch SLA in milliseconds.', 'tier2_sla_ms'),
    tier3_sla_ms: rssFeedCrawlField('Tier 3 fetch SLA in milliseconds.', 'tier3_sla_ms'),
    tier4_sla_ms: rssFeedCrawlField('Tier 4 fetch SLA in milliseconds.', 'tier4_sla_ms'),
    tier5_sla_ms: rssFeedCrawlField('Tier 5 fetch SLA in milliseconds.', 'tier5_sla_ms'),
    capacity_budget: rssFeedCrawlField(
      'Maximum RSS feeds dispatched per scheduler run.',
      'capacity_budget',
    ),
    raw_read_budget: rssFeedCrawlField(
      'Maximum raw RSS feed state rows scanned per scheduler sweep.',
      'raw_read_budget',
    ),
    page_raw_read_multiplier: rssFeedCrawlField(
      'Multiplier applied to page size to bound raw RSS feed state rows scanned per page.',
      'page_raw_read_multiplier',
    ),
    discovery_max_response_size_bytes: rssFeedCrawlField(
      'Maximum HTML response size in bytes fetched for RSS feed autodiscovery.',
      'discovery_max_response_size_bytes',
    ),
    youtube_discovery_max_response_size_bytes: rssFeedCrawlField(
      'Maximum HTML response size in bytes fetched for YouTube channel page RSS autodiscovery.',
      'youtube_discovery_max_response_size_bytes',
    ),
  },
  validate: validateRssFeedCrawlConfig,
})

function rssFeedCrawlField(description: string, key: keyof typeof RSS_FEED_CRAWL_MIN_VALUES) {
  return {
    description,
    minValue: RSS_FEED_CRAWL_MIN_VALUES[key],
    maxValue: RSS_FEED_CRAWL_MAX_VALUES[key],
    integer: true,
  }
}
