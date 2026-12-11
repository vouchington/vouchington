import { describe, expect, it } from 'vitest'
import { dynamicConfigRegistry } from './registry.mts'
import { contributionLimitConfig } from '@services/contribution-gating/limits-config'
import { FETCH_RETRY_INTERVAL_MAX_MS } from '@services/crawlers/fetch-retry-config'
import { RSS_FEED_CRAWL_MAX_VALUES } from '@services/rss-feeds/crawl-config'
import { getUserImportExportConfig } from '@services/user-import-export/config'
import { normalizeFields } from '@vouchington/dynamic-config'
import { DynamicConfigValidationError, validateDynamicConfigUpdate } from 'valkyries/dynamic-config'

const VALID_USER_IMPORT_EXPORT_FIELDS = { ...getUserImportExportConfig() }

const VALID_RSS_FEED_CRAWL_FIELDS = {
  should_ignore_robots_txt: true,
  tier1_sla_ms: 1,
  tier2_sla_ms: 2,
  tier3_sla_ms: 3,
  tier4_sla_ms: 4,
  tier5_sla_ms: 5,
  capacity_budget: 100,
  raw_read_budget: 1_000,
  page_raw_read_multiplier: 4,
  discovery_max_response_size_bytes: 256 * 1024,
  youtube_discovery_max_response_size_bytes: 4 * 1024 * 1024,
}

describe('dynamic-config-admin registry validators', () => {
  it('registers the shared fetch retry interval with bounded operator input', () => {
    const refreshEntry = dynamicConfigRegistry.get('crawler-refresh-work-config')
    expect(refreshEntry?.fields).not.toHaveProperty('recent_crawl_cooldown_minutes')
    const entry = dynamicConfigRegistry.get('fetch-retry-config')
    expect(entry?.fields.retry_interval_ms).toMatchObject({
      minValue: 1,
      maxValue: FETCH_RETRY_INTERVAL_MAX_MS,
      integer: true,
    })
    expect(() =>
      validateRegistryChange(entry, {
        retry_interval_ms: FETCH_RETRY_INTERVAL_MAX_MS + 1,
      }),
    ).toThrow(
      `Field retry_interval_ms must be less than or equal to ${FETCH_RETRY_INTERVAL_MAX_MS}`,
    )
  })

  it('rejects non-positive rate limit numbers', () => {
    const entry = dynamicConfigRegistry.get('rate-limit-thresholds')

    expect(entry?.fields).not.toHaveProperty('enabled')
    expect(() => validateRegistryChange(entry, { read_tier0: 0 })).toThrow(
      'Field read_tier0 must be a positive finite number',
    )
  })

  it('does not expose the removed RSS crawl mode switch', () => {
    const entry = dynamicConfigRegistry.get('rss-feed-crawl-config')
    expect(entry?.fields).not.toHaveProperty('enabled')
  })

  it('rejects reCAPTCHA thresholds outside the score range', () => {
    const entry = dynamicConfigRegistry.get('recaptcha-config')

    expect(() => validateRegistryChange(entry, { enabled: true, block_threshold: 2 })).toThrow(
      'Field block_threshold must be less than or equal to 1',
    )
  })

  it('rejects post content limits below their minimums', () => {
    const entry = dynamicConfigRegistry.get('post-content-limits-config')

    expect(() =>
      validateRegistryChange(entry, {
        experience_topic_ids_max_items: 1,
        review_topic_ratings_max_items: 1,
      }),
    ).toThrow('Field review_topic_ratings_max_items must be greater than or equal to 2')
  })

  it('registers the post related URL summary bound', () => {
    const entry = dynamicConfigRegistry.get('post-related-url-display-config')

    expect(entry?.fields.summary_limit).toMatchObject({
      minValue: 1,
      maxValue: 10,
      integer: true,
    })
  })

  it('rejects contribution limits below disabled sentinel', () => {
    const entry = dynamicConfigRegistry.get('contribution-rate-limits')

    expect(() =>
      validateRegistryChange(entry, {
        ...(contributionLimitConfig.defaultFields as Record<string, number>),
        review_free_daily_limit: -2,
      }),
    ).toThrow(DynamicConfigValidationError)
  })

  it('rejects non-positive contribution limit windows', () => {
    const entry = dynamicConfigRegistry.get('contribution-rate-limits')

    expect(() =>
      validateRegistryChange(entry, {
        ...(contributionLimitConfig.defaultFields as Record<string, number>),
        review_free_short_window_seconds: 0,
      }),
    ).toThrow(DynamicConfigValidationError)
  })

  it('rejects unordered RSS feed discoverability thresholds', () => {
    const entry = dynamicConfigRegistry.get('rss-feed-discoverability-config')

    expect(() =>
      validateRegistryChange(entry, {
        make_undiscoverable_max_net_score: 5,
        make_discoverable_alt_min_net_score: 4,
        make_discoverable_min_net_score: 3,
        make_discoverable_min_subscriptions: 10,
      }),
    ).toThrow('RSS feed discoverability thresholds must satisfy')
  })

  it('rejects negative RSS feed discoverability subscription thresholds', () => {
    const entry = dynamicConfigRegistry.get('rss-feed-discoverability-config')

    expect(() =>
      validateRegistryChange(entry, {
        make_undiscoverable_max_net_score: -5,
        make_discoverable_alt_min_net_score: 0,
        make_discoverable_min_net_score: 5,
        make_discoverable_min_subscriptions: -1,
      }),
    ).toThrow('Field make_discoverable_min_subscriptions must be greater than or equal to 0')
  })

  it('rejects moderation confidence thresholds outside 0–1', () => {
    const entry = dynamicConfigRegistry.get('moderation-config')

    expect(() => validateRegistryChange(entry, { ai_generated_confidence_threshold: 1.5 })).toThrow(
      'Field ai_generated_confidence_threshold must be less than or equal to 1',
    )
  })

  it('rejects non-positive integers for Vertex batch config fields', () => {
    const entry = dynamicConfigRegistry.get('gemini-embeddings-batch-config')

    expect(() => validateRegistryChange(entry, { max_inflight_jobs: 0 })).toThrow(
      'Field max_inflight_jobs must be greater than or equal to 1',
    )
    expect(() => validateRegistryChange(entry, { stale_ttl_hours: -5 })).toThrow(
      'Field stale_ttl_hours must be greater than or equal to 96',
    )
    expect(() => validateRegistryChange(entry, { stale_ttl_hours: 145 })).toThrow(
      'Field stale_ttl_hours must be less than or equal to 144',
    )
  })

  it('rejects unordered RSS feed crawl SLAs', () => {
    expect(() => validateRssFeedCrawl({ tier1_sla_ms: 5, tier2_sla_ms: 4 })).toThrow(
      'RSS feed crawl SLAs must be ordered',
    )
  })

  it('rejects non-positive safe integers for RSS feed crawl fields', () => {
    expect(() => validateRssFeedCrawl({ capacity_budget: Number.MAX_SAFE_INTEGER + 1 })).toThrow(
      'Field capacity_budget must be a safe integer',
    )
  })

  it('rejects RSS feed crawl fields above their maximums', () => {
    expect(() =>
      validateRssFeedCrawl({ tier5_sla_ms: RSS_FEED_CRAWL_MAX_VALUES.tier5_sla_ms + 1 }),
    ).toThrow('Field tier5_sla_ms must be less than or equal to 604800000')
    expect(() =>
      validateRssFeedCrawl({ capacity_budget: RSS_FEED_CRAWL_MAX_VALUES.capacity_budget + 1 }),
    ).toThrow('Field capacity_budget must be less than or equal to 10000')
    expect(() =>
      validateRssFeedCrawl({ raw_read_budget: RSS_FEED_CRAWL_MAX_VALUES.raw_read_budget + 1 }),
    ).toThrow('Field raw_read_budget must be less than or equal to 10000')
    expect(() =>
      validateRssFeedCrawl({
        page_raw_read_multiplier: RSS_FEED_CRAWL_MAX_VALUES.page_raw_read_multiplier + 1,
      }),
    ).toThrow('Field page_raw_read_multiplier must be less than or equal to 100')
    expect(() =>
      validateRssFeedCrawl({
        discovery_max_response_size_bytes:
          RSS_FEED_CRAWL_MAX_VALUES.discovery_max_response_size_bytes + 1,
      }),
    ).toThrow('Field discovery_max_response_size_bytes must be less than or equal to 4194304')
    expect(() =>
      validateRssFeedCrawl({
        youtube_discovery_max_response_size_bytes:
          RSS_FEED_CRAWL_MAX_VALUES.youtube_discovery_max_response_size_bytes + 1,
      }),
    ).toThrow(
      'Field youtube_discovery_max_response_size_bytes must be less than or equal to 4194304',
    )
  })

  it('rejects non-number RSS feed crawl numeric fields', () => {
    expect(() => validateRssFeedCrawl({ tier1_sla_ms: null as unknown as number })).toThrow(
      'Field tier1_sla_ms must be a finite number',
    )
    expect(() => validateRssFeedCrawl({ tier5_sla_ms: '5' as unknown as number })).toThrow(
      'Field tier5_sla_ms must be a finite number',
    )
  })

  it('rejects out-of-range user import/export limits', () => {
    const entry = dynamicConfigRegistry.get('user-import-export-config')

    expect(() =>
      validateRegistryChange(entry, {
        ...VALID_USER_IMPORT_EXPORT_FIELDS,
        sync_export_max_items: 0,
      }),
    ).toThrow(DynamicConfigValidationError)
    expect(() =>
      validateRegistryChange(entry, {
        ...VALID_USER_IMPORT_EXPORT_FIELDS,
        sync_export_max_items: 50_001,
      }),
    ).toThrow('Field sync_export_max_items must be less than or equal to 50000')
    expect(() =>
      validateRegistryChange(entry, {
        ...VALID_USER_IMPORT_EXPORT_FIELDS,
        rss_feed_import_budget_ms: 25_001,
      }),
    ).toThrow('Field rss_feed_import_budget_ms must be less than or equal to 25000')
    expect(() =>
      validateRegistryChange(entry, {
        ...VALID_USER_IMPORT_EXPORT_FIELDS,
        import_dispatch_page_size: 0,
      }),
    ).toThrow('Field import_dispatch_page_size must be greater than or equal to 1')
  })

  it('rejects non-number user import/export limits', () => {
    const entry = dynamicConfigRegistry.get('user-import-export-config')

    expect(() =>
      validateRegistryChange(entry, {
        ...VALID_USER_IMPORT_EXPORT_FIELDS,
        sync_export_max_items: true,
      }),
    ).toThrow(DynamicConfigValidationError)
  })
})

function validateRssFeedCrawl(overrides: Partial<typeof VALID_RSS_FEED_CRAWL_FIELDS>): void {
  const entry = dynamicConfigRegistry.get('rss-feed-crawl-config')
  validateRegistryChange(entry, { ...VALID_RSS_FEED_CRAWL_FIELDS, ...overrides })
}

function validateRegistryChange(
  entry: ReturnType<typeof dynamicConfigRegistry.get>,
  changes: Record<string, unknown>,
): void {
  if (!entry) throw new Error('Dynamic-config registry entry missing')
  validateDynamicConfigUpdate(entry, normalizeFields(entry, entry.config.defaultFields), changes)
}

describe('follower distribution sender policy validation', () => {
  it.each([
    ['follower_distribution_max_requests', 101],
    ['follower_distribution_max_requests', 0],
    ['follower_distribution_max_requests', 1.5],
    ['follower_distribution_window_seconds', 3_601],
    ['follower_distribution_window_seconds', 0],
    ['follower_distribution_window_seconds', 1.5],
  ])('rejects invalid follower distribution sender policy %s=%s', (field, value) => {
    const entry = dynamicConfigRegistry.get('route-rate-limit-config')!
    expect(() =>
      validateDynamicConfigUpdate(entry, normalizeFields(entry, entry.config.defaultFields), {
        [field]: value,
      }),
    ).toThrow(DynamicConfigValidationError)
  })
})
