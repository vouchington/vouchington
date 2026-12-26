import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { detectCommunityLanguage } from '../entities/communities.mts'
import { detectCrawlLanguage } from '../entities/crawls.mts'
import { detectPostLanguage } from '../entities/posts.mts'
import { detectRssFeedItemLanguage } from '../entities/rss-feed-items.mts'
import { detectTopicLanguage } from '../entities/topics.mts'
import { detectUserLanguage } from '../entities/users.mts'

describe('single-entity language detection reads the replica and fails when the row is missing', () => {
  it.each([
    ['detectCommunityLanguage', detectCommunityLanguage],
    ['detectCrawlLanguage', detectCrawlLanguage],
    ['detectPostLanguage', detectPostLanguage],
    ['detectRssFeedItemLanguage', detectRssFeedItemLanguage],
    ['detectTopicLanguage', detectTopicLanguage],
    ['detectUserLanguage', detectUserLanguage],
  ])('%s', async (marker, detect) => {
    const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, () =>
      expect(detect(randomUUID())).rejects.toBeInstanceOf(ReplicaRowMissingError),
    )
    expect(pools).toEqual(['read'])
  })
})
