import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const WEB_SEARCH_MAX_VALUES = {
  vouch_scan_cap: 10_000,
  vouch_count_cap: 1000,
  random_cap: 1000,
  vouch_weight: 100,
  site_weight: 100,
  chunk_cap: 10_000,
  community_window_days: 90,
  following_window_days: 730,
}
const SEARCH_DEFAULTS = {
  vouch_scan_cap: 1000,
  vouch_count_cap: 100,
  random_cap: 200,
  vouch_weight: 2,
  site_weight: 1,
}
const DEFAULT_CHUNK_CAP = 1_000
const DEFAULT_COMMUNITY_WINDOW_DAYS = 30
const DEFAULT_FOLLOWING_WINDOW_DAYS = 365

export const webSearchConfig = new DynamicConfig({
  key: 'web-search-config',
  fieldTypes: {
    vouch_scan_cap: 'number',
    vouch_count_cap: 'number',
    random_cap: 'number',
    vouch_weight: 'number',
    site_weight: 'number',
    chunk_cap: 'number',
    community_window_days: 'number',
    following_window_days: 'number',
  },
  defaultFields: {
    ...SEARCH_DEFAULTS,
    chunk_cap: DEFAULT_CHUNK_CAP,
    community_window_days: DEFAULT_COMMUNITY_WINDOW_DAYS,
    following_window_days: DEFAULT_FOLLOWING_WINDOW_DAYS,
  },
})

export function getSearchSetting(field: keyof typeof SEARCH_DEFAULTS) {
  return getBoundedPositiveIntegerField(webSearchConfig, field, {
    defaultValue: SEARCH_DEFAULTS[field],
    maxValue: WEB_SEARCH_MAX_VALUES[field],
  })
}

/** Matching crawl chunks ranked before the best chunk per URL is chosen. */
export function getWebSearchChunkCap(): number {
  return getBoundedPositiveIntegerField(webSearchConfig, 'chunk_cap', {
    defaultValue: DEFAULT_CHUNK_CAP,
    maxValue: WEB_SEARCH_MAX_VALUES.chunk_cap,
  })
}

/** Days of member activity read for links from everyone, or from people the viewer follows. */
export function getCommunityLinksWindowDays(scope: 'community' | 'following'): number {
  return scope === 'following'
    ? getBoundedPositiveIntegerField(webSearchConfig, 'following_window_days', {
        defaultValue: DEFAULT_FOLLOWING_WINDOW_DAYS,
        maxValue: WEB_SEARCH_MAX_VALUES.following_window_days,
      })
    : getBoundedPositiveIntegerField(webSearchConfig, 'community_window_days', {
        defaultValue: DEFAULT_COMMUNITY_WINDOW_DAYS,
        maxValue: WEB_SEARCH_MAX_VALUES.community_window_days,
      })
}
