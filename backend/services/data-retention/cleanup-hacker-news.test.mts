import { createTestUrlWithHostname, insertHackerNewsReferencesForTest } from '@voucha/test-helpers'
import {
  getHackerNewsItemsByUrlIds,
  getHackerNewsTotalsByUrlIds,
} from '@services/urls/hacker-news-references-read'
import { getHackerNewsLookupTargets } from '@services/urls/hacker-news-lookup-state'
import { cleanupHackerNewsReferences } from './cleanup-hacker-news.mts'
import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '../../test-helpers/dynamic-config.mts'
import { createHackerNewsRetentionFixtureForTest } from '../../test-helpers/hacker-news-retention.mts'
import { hackerNewsVisibilityConfig } from '../urls/hacker-news-visibility-config.mts'
import { hackerNewsQueueConfig } from '../../queues/hacker-news/config.mts'
import { runDataRetentionCleanup } from './cleanup.mts'
import { hackerNewsWorkConfig } from '../urls/hacker-news-work-limits.mts'

describe('Hacker News reference retention', () => {
  it('evicts cached counts, lookup time and stories after a committed retention pass', async () => {
    const id = await createTestUrlWithHostname()
    await insertHackerNewsReferencesForTest({
      url_id: id,
      story_count: 1,
      comment_count: 0,
      stories: [
        {
          hacker_news_item_id: 1,
          points: 10,
          reply_count: 0,
          posted_at: '2026-01-02T03:04:05.000Z',
        },
      ],
      comments: [],
    })
    expect((await getHackerNewsTotalsByUrlIds([id])).has(id)).toBe(true)
    expect((await getHackerNewsItemsByUrlIds([id])).has(id)).toBe(true)
    await cleanupHackerNewsReferences({ urlIds: [id], now: new Date('2100-01-01') })
    expect((await getHackerNewsTotalsByUrlIds([id])).has(id)).toBe(false)
    expect((await getHackerNewsItemsByUrlIds([id])).has(id)).toBe(false)
    expect((await getHackerNewsLookupTargets([id]))[0]?.looked_up_at).toBeNull()
  })
  it('caps each run, resumes expired rows, and retains zero-hit lookups at the cutoff', async () => {
    await Promise.all([
      hackerNewsWorkConfig.waitForInitialization(),
      hackerNewsQueueConfig.waitForInitialization(),
      hackerNewsVisibilityConfig.waitForInitialization(),
    ])
    onTestFinished(
      overrideDynamicConfigFieldsForTest(hackerNewsQueueConfig, { lookups_enabled: false }),
    )
    onTestFinished(
      overrideDynamicConfigFieldsForTest(hackerNewsVisibilityConfig, { references_visible: false }),
    )
    onTestFinished(
      overrideDynamicConfigFieldsForTest(hackerNewsWorkConfig, {
        retention_days: 30,
        retention_batch_size: 1,
        retention_max_batches: 1,
      }),
    )
    await using fixture = await createHackerNewsRetentionFixtureForTest()
    expect(await fixture.read()).toEqual({
      totals: {
        [fixture.expired]: { story_count: 1, comment_count: 1 },
        [fixture.expiredZero]: { story_count: 0, comment_count: 0 },
        [fixture.liveZero]: { story_count: 0, comment_count: 0 },
      },
      stories: [fixture.expired],
      comments: [fixture.expired],
    })

    const skipped = await runDataRetentionCleanup({ batchSize: 1, maxBatches: 1 }, { families: [] })
    expect(skipped.hackerNewsReferences).toEqual({ deleted: 0, hasMore: false })
    expect((await fixture.read()).totals).toHaveProperty(fixture.expired)

    expect(await fixture.cleanup()).toEqual({ deleted: 1, hasMore: true })
    expect(await fixture.read()).toEqual({
      totals: {
        [fixture.expiredZero]: { story_count: 0, comment_count: 0 },
        [fixture.liveZero]: { story_count: 0, comment_count: 0 },
      },
      stories: [],
      comments: [],
    })

    expect(await fixture.cleanup()).toEqual({ deleted: 1, hasMore: true })
    const remaining = {
      totals: { [fixture.liveZero]: { story_count: 0, comment_count: 0 } },
      stories: [],
      comments: [],
    }
    expect(await fixture.read()).toEqual(remaining)
    expect(await fixture.cleanup()).toEqual({ deleted: 0, hasMore: false })
    expect(await fixture.read()).toEqual(remaining)
  })
})
