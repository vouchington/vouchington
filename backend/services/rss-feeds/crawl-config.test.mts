import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  getCrawlCapacityBudget,
  getCrawlPageRawReadMultiplier,
  getCrawlRawReadBudget,
  getFeedDiscoveryMaxResponseSizeBytes,
  getTierSlaMs,
  getYouTubeFeedDiscoveryMaxResponseSizeBytes,
  isRobotsTxtIgnoredForFeeds,
  rssFeedCrawlConfig,
} from './crawl-config.mts'

describe('crawl-config', () => {
  beforeAll(async () => {
    await rssFeedCrawlConfig.waitForInitialization()
  })

  afterAll(async () => {
    await rssFeedCrawlConfig.close()
  })

  describe('getTierSlaMs', () => {
    it.each([
      [1, 300_000],
      [2, 900_000],
      [3, 3_600_000],
      [4, 7_200_000],
      [5, 86_400_000],
    ] as const)('returns the default SLA for tier %i', (tier, expectedMs) => {
      expect(getTierSlaMs(tier)).toBe(expectedMs)
    })

    it('overrides SLA when a valid value is set', async () => {
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { tier1_sla_ms: 10 * 60_000 })
      expect(getTierSlaMs(1)).toBe(10 * 60_000)
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { tier1_sla_ms: 5 * 60_000 })
    })

    it('falls back to default when SLA is set to an invalid value', async () => {
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { tier1_sla_ms: -1 })
      expect(getTierSlaMs(1)).toBe(5 * 60_000)
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { tier1_sla_ms: 5 * 60_000 })
    })

    it('falls back to default when SLA exceeds the maximum', async () => {
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        tier5_sla_ms: 604_800_001,
      })
      expect(getTierSlaMs(5)).toBe(86_400_000)
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { tier5_sla_ms: 24 * 60 * 60_000 })
    })
  })

  describe('isRobotsTxtIgnoredForFeeds', () => {
    it('returns true by default (robots.txt bypass is on globally)', () => {
      expect(isRobotsTxtIgnoredForFeeds()).toBe(true)
    })

    it('returns false when should_ignore_robots_txt is set to false via config', async () => {
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { should_ignore_robots_txt: false })
      try {
        expect(isRobotsTxtIgnoredForFeeds()).toBe(false)
      } finally {
        overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { should_ignore_robots_txt: true })
      }
    })
  })

  describe('getCrawlCapacityBudget', () => {
    it('returns 100 by default', () => {
      expect(getCrawlCapacityBudget()).toBe(100)
    })

    it('returns overridden value when valid', async () => {
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { capacity_budget: 200 })
      expect(getCrawlCapacityBudget()).toBe(200)
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { capacity_budget: 100 })
    })

    it('falls back to default when value exceeds the maximum', async () => {
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        capacity_budget: 10_001,
      })
      expect(getCrawlCapacityBudget()).toBe(100)
      overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, { capacity_budget: 100 })
    })
  })

  describe('getCrawlRawReadBudget', () => {
    it('returns 1000 by default and respects valid overrides within hard max', () => {
      expect(getCrawlRawReadBudget()).toBe(1_000)
      const restoreValid = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        raw_read_budget: 2_500,
      })
      try {
        expect(getCrawlRawReadBudget()).toBe(2_500)
      } finally {
        restoreValid()
      }
      const restoreHigh = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        raw_read_budget: 10_001,
      })
      try {
        expect(getCrawlRawReadBudget()).toBe(1_000)
      } finally {
        restoreHigh()
      }
    })
  })

  describe('getCrawlPageRawReadMultiplier', () => {
    it('returns 4 by default and respects valid overrides within hard max', () => {
      expect(getCrawlPageRawReadMultiplier()).toBe(4)
      const restoreValid = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        page_raw_read_multiplier: 8,
      })
      try {
        expect(getCrawlPageRawReadMultiplier()).toBe(8)
      } finally {
        restoreValid()
      }
      const restoreHigh = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        page_raw_read_multiplier: 101,
      })
      try {
        expect(getCrawlPageRawReadMultiplier()).toBe(4)
      } finally {
        restoreHigh()
      }
    })
  })

  describe('getFeedDiscoveryMaxResponseSizeBytes', () => {
    it('returns 256 KiB by default and respects valid overrides within hard max', () => {
      expect(getFeedDiscoveryMaxResponseSizeBytes()).toBe(256 * 1024)
      const restoreValid = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        discovery_max_response_size_bytes: 512 * 1024,
      })
      try {
        expect(getFeedDiscoveryMaxResponseSizeBytes()).toBe(512 * 1024)
      } finally {
        restoreValid()
      }
      const restoreLow = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        discovery_max_response_size_bytes: 0,
      })
      try {
        expect(getFeedDiscoveryMaxResponseSizeBytes()).toBe(256 * 1024)
      } finally {
        restoreLow()
      }
      const restoreHigh = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        discovery_max_response_size_bytes: 4 * 1024 * 1024 + 1,
      })
      try {
        expect(getFeedDiscoveryMaxResponseSizeBytes()).toBe(256 * 1024)
      } finally {
        restoreHigh()
      }
    })
  })

  describe('getYouTubeFeedDiscoveryMaxResponseSizeBytes', () => {
    it('returns 4 MiB by default and respects valid overrides within hard max', () => {
      expect(getYouTubeFeedDiscoveryMaxResponseSizeBytes()).toBe(4 * 1024 * 1024)
      const restoreValid = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        youtube_discovery_max_response_size_bytes: 2 * 1024 * 1024,
      })
      try {
        expect(getYouTubeFeedDiscoveryMaxResponseSizeBytes()).toBe(2 * 1024 * 1024)
      } finally {
        restoreValid()
      }
      const restoreLow = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        youtube_discovery_max_response_size_bytes: -1,
      })
      try {
        expect(getYouTubeFeedDiscoveryMaxResponseSizeBytes()).toBe(4 * 1024 * 1024)
      } finally {
        restoreLow()
      }
      const restoreHigh = overrideDynamicConfigFieldsForTest(rssFeedCrawlConfig, {
        youtube_discovery_max_response_size_bytes: 4 * 1024 * 1024 + 1,
      })
      try {
        expect(getYouTubeFeedDiscoveryMaxResponseSizeBytes()).toBe(4 * 1024 * 1024)
      } finally {
        restoreHigh()
      }
    })
  })
})
