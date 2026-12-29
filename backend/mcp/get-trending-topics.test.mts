import { beforeAll, describe, expect, it } from 'vitest'
import getTrendingTopicsTool from './get-trending-topics.mts'
import { createTestUser } from '@voucha/test-helpers'
import {
  createTrendingTopicCursorBefore,
  createTrendingTopicsDataBatch,
} from '@voucha/test-helpers/entities/trending-topics'
import { refreshMaterializedViewForTest } from '@voucha/test-helpers/refresh-materialized-view-for-test'
import type { PrivateUser } from '@services/users/types'

describe('discover_topics.trending tool — real DB', () => {
  let user: PrivateUser
  let trendingTopicId: string

  beforeAll(async () => {
    user = await createTestUser()

    // The mixed topic scores six. Three lower scores guarantee overflow for limit three.
    const [mixed] = await createTrendingTopicsDataBatch(
      [1, 0, 0, 0].map(rssItemTagCount => ({ postTagCount: 1, rssItemTagCount, netVote: 1 })),
      user.id,
    )
    trendingTopicId = mixed!.topicId
    await refreshMaterializedViewForTest('mv_trending_topics')
  })

  it('returns trending topics', async () => {
    const execute = getTrendingTopicsTool.function(user)
    const result = await execute({})

    expect(result.success).toBe(true)
    expect(result.time_range).toBe('week')
    expect(result.results.length).toBeGreaterThan(0)
    for (const r of result.results) {
      expect(r).toHaveProperty('id')
      expect(r).toHaveProperty('trending_score')
      expect(r).toHaveProperty('post_tag_count')
      expect(r).toHaveProperty('rss_item_tag_count')
    }
  })

  it('returns the weekly score and tag counts at the test topic’s cursor', async () => {
    const execute = getTrendingTopicsTool.function(user)
    const result = await execute({
      time_range: 'week',
      limit: 1,
      after: createTrendingTopicCursorBefore(trendingTopicId, 6),
    })

    expect(result.success).toBe(true)
    expect(result.results).toMatchObject([
      { id: trendingTopicId, trending_score: 6, post_tag_count: 1, rss_item_tag_count: 1 },
    ])
  })

  it('respects time_range parameter', async () => {
    const execute = getTrendingTopicsTool.function(user)
    const result = await execute({ time_range: 'day' })

    expect(result.success).toBe(true)
    expect(result.time_range).toBe('day')
  })

  it('respects limit parameter', async () => {
    const execute = getTrendingTopicsTool.function(user)
    const result = await execute({ limit: 3 })

    expect(result.success).toBe(true)
    expect(result.results).toHaveLength(3)
    expect(result.page_info.has_next_page).toBe(true)
  })
})
