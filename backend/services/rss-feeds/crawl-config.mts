import { DynamicConfig } from '@data-stores/valkey'

export type RssFeedCrawlTier = 1 | 2 | 3 | 4 | 5
export type RssFeedCrawlNumberField =
  | 'tier1_sla_ms'
  | 'tier2_sla_ms'
  | 'tier3_sla_ms'
  | 'tier4_sla_ms'
  | 'tier5_sla_ms'
  | 'capacity_budget'
  | 'raw_read_budget'
  | 'page_raw_read_multiplier'
  | 'discovery_max_response_size_bytes'
  | 'youtube_discovery_max_response_size_bytes'

const DEFAULTS = {
  should_ignore_robots_txt: true,
  tier1_sla_ms: 5 * 60_000,
  tier2_sla_ms: 15 * 60_000,
  tier3_sla_ms: 60 * 60_000,
  tier4_sla_ms: 2 * 60 * 60_000,
  tier5_sla_ms: 24 * 60 * 60_000,
  capacity_budget: 100,
  raw_read_budget: 1_000,
  page_raw_read_multiplier: 4,
  discovery_max_response_size_bytes: 256 * 1024,
  youtube_discovery_max_response_size_bytes: 4 * 1024 * 1024,
}

export const RSS_FEED_CRAWL_MIN_VALUES: Record<RssFeedCrawlNumberField, number> = {
  tier1_sla_ms: 1,
  tier2_sla_ms: 1,
  tier3_sla_ms: 1,
  tier4_sla_ms: 1,
  tier5_sla_ms: 1,
  capacity_budget: 1,
  raw_read_budget: 1,
  page_raw_read_multiplier: 1,
  discovery_max_response_size_bytes: 1,
  youtube_discovery_max_response_size_bytes: 1,
}

export const RSS_FEED_CRAWL_MAX_VALUES: Record<RssFeedCrawlNumberField, number> = {
  tier1_sla_ms: 7 * 24 * 60 * 60_000,
  tier2_sla_ms: 7 * 24 * 60 * 60_000,
  tier3_sla_ms: 7 * 24 * 60 * 60_000,
  tier4_sla_ms: 7 * 24 * 60 * 60_000,
  tier5_sla_ms: 7 * 24 * 60 * 60_000,
  capacity_budget: 10_000,
  raw_read_budget: 10_000,
  page_raw_read_multiplier: 100,
  discovery_max_response_size_bytes: 4 * 1024 * 1024,
  youtube_discovery_max_response_size_bytes: 4 * 1024 * 1024,
}

export const rssFeedCrawlConfig = new DynamicConfig({
  key: 'rss-feed-crawl-config',
  fieldTypes: {
    should_ignore_robots_txt: 'boolean',
    tier1_sla_ms: 'number',
    tier2_sla_ms: 'number',
    tier3_sla_ms: 'number',
    tier4_sla_ms: 'number',
    tier5_sla_ms: 'number',
    capacity_budget: 'number',
    raw_read_budget: 'number',
    page_raw_read_multiplier: 'number',
    discovery_max_response_size_bytes: 'number',
    youtube_discovery_max_response_size_bytes: 'number',
  },
  defaultFields: DEFAULTS,
})

export function isRobotsTxtIgnoredForFeeds(): boolean {
  const value = rssFeedCrawlConfig.getFields().should_ignore_robots_txt
  return typeof value === 'boolean' ? value : DEFAULTS.should_ignore_robots_txt
}

export function getTierSlaMs(tier: RssFeedCrawlTier): number {
  const fields = rssFeedCrawlConfig.getFields()
  const key = `tier${tier}_sla_ms` as RssFeedCrawlNumberField
  const v = fields[key]
  const defaultVal = DEFAULTS[key] as number
  return isValidNumberField(key, v) ? v : defaultVal
}

export function getCrawlCapacityBudget(): number {
  const v = rssFeedCrawlConfig.getFields().capacity_budget
  return isValidNumberField('capacity_budget', v) ? v : DEFAULTS.capacity_budget
}

export function getCrawlRawReadBudget(): number {
  const v = rssFeedCrawlConfig.getFields().raw_read_budget
  return isValidNumberField('raw_read_budget', v) ? v : DEFAULTS.raw_read_budget
}

export function getCrawlPageRawReadMultiplier(): number {
  const v = rssFeedCrawlConfig.getFields().page_raw_read_multiplier
  return isValidNumberField('page_raw_read_multiplier', v) ? v : DEFAULTS.page_raw_read_multiplier
}

export function getFeedDiscoveryMaxResponseSizeBytes(): number {
  const v = rssFeedCrawlConfig.getFields().discovery_max_response_size_bytes
  return isValidNumberField('discovery_max_response_size_bytes', v)
    ? v
    : DEFAULTS.discovery_max_response_size_bytes
}

export function getYouTubeFeedDiscoveryMaxResponseSizeBytes(): number {
  const v = rssFeedCrawlConfig.getFields().youtube_discovery_max_response_size_bytes
  return isValidNumberField('youtube_discovery_max_response_size_bytes', v)
    ? v
    : DEFAULTS.youtube_discovery_max_response_size_bytes
}

function isValidNumberField(field: RssFeedCrawlNumberField, value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= RSS_FEED_CRAWL_MIN_VALUES[field] &&
    value <= RSS_FEED_CRAWL_MAX_VALUES[field]
  )
}
