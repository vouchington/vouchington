import { describe, expect, it } from 'vitest'
import {
  createTestTopic,
  createTestUser,
  insertEntityRelation,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers'
import { softDeleteRssFeedById } from '@services/rss-feeds/delete'
import { updateRssFeedById } from '@services/rss-feeds/update'
import { getRecommendedRssFeeds } from './get-recommendations.mts'

describe('RSS recommendation eligibility', () => {
  it.each(['topic', 'collaborative'] as const)(
    '%s recommendations exclude disabled, undiscoverable and soft-deleted feeds',
    async source => {
      const viewer = await createTestUser()
      const admin = await createTestUser({ administrator: true })
      const candidates = await Promise.all(
        Array.from({ length: 4 }, async () => {
          const topic = await createTestTopic({ user: admin })
          const feed = await insertTestRssFeedDirect({ topicId: topic.id })
          return { topicId: topic.id, feedId: feed.id }
        }),
      )

      if (source === 'topic') {
        await Promise.all(
          candidates.map(({ topicId }) =>
            insertEntityRelation('relation__user__follow__topic', viewer.id, topicId),
          ),
        )
      } else {
        const neighbor = await createTestUser()
        const seed = await insertTestRssFeedDirect({})
        await insertEntityRelation('relation__user__follow__rss_feed', viewer.id, seed.id)
        await insertEntityRelation('relation__user__follow__rss_feed', neighbor.id, seed.id)
        await Promise.all(
          candidates.map(({ feedId }) =>
            insertEntityRelation('relation__user__follow__rss_feed', neighbor.id, feedId),
          ),
        )
      }

      const ids = candidates.map(candidate => candidate.feedId)
      const [control, disabled, hidden, deleted] = ids
      const options = { source, limit: 10 }
      const before = await getRecommendedRssFeeds(viewer.id, options)
      expect(before.results.map(result => result.id)).toEqual(expect.arrayContaining(ids))

      await updateRssFeedById(disabled, { is_enabled: false, discoverable: true })
      await updateRssFeedById(hidden, { is_enabled: true, discoverable: false })
      await softDeleteRssFeedById(deleted)

      const after = await getRecommendedRssFeeds(viewer.id, options)
      expect(after.results.map(result => result.id)).toEqual([control])
    },
  )
})
