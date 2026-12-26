import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { detectCommunityLanguage } from '../entities/communities.mts'
import { detectCrawlLanguage } from '../entities/crawls.mts'
import { detectPostLanguage } from '../entities/posts.mts'
import { detectRssFeedItemLanguage } from '../entities/rss-feed-items.mts'
import { detectTopicLanguage } from '../entities/topics.mts'
import { detectUserLanguage } from '../entities/users.mts'

// Each job follows the write of its row, so a lagging replica would miss it or serve its old text.
describe('single-entity language detection reads the primary', () => {
  it.each([
    ['detectCommunityLanguage', detectCommunityLanguage],
    ['detectCrawlLanguage', detectCrawlLanguage],
    ['detectPostLanguage', detectPostLanguage],
    ['detectRssFeedItemLanguage', detectRssFeedItemLanguage],
    ['detectRssFeedItemLanguage:fallback', detectRssFeedItemLanguage],
    ['detectTopicLanguage', detectTopicLanguage],
    ['detectUserLanguage', detectUserLanguage],
  ])('%s', async (marker, detect) => {
    const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, () =>
      detect(randomUUID()),
    )
    expect(pools).toEqual(['write'])
  })
})
