import { it, expect, describe, beforeAll } from 'vitest'
import { getOwnerProfileMetricsCached } from './metrics-owner-cache.mts'
import { getUserMetricsByAnyCached } from './metrics.mts'
import {
  createTestUser,
  createUserProfileFixture,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers'
import { softDeleteTopic } from '../../test-helpers/entities/topics/deletion.mts'
import { upsertRecentlyViewed } from '@services/recently-viewed'
import type { PrivateUser } from '@services/users/types'
describe('metrics', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })
  describe('getUserMetricsByAny', () => {
    it('retrieves metrics by UUID', async () => {
      const metrics = await getUserMetricsByAnyCached(user.id)

      expect(metrics).toBeDefined()
      expect(metrics).toMatchObject({
        __entity_type: 'user_metrics',
        id: user.id,
      })
    })

    it('retrieves metrics by username', async () => {
      const random = Math.random().toString(36).slice(2, 15)
      const username = `testuser${random}`
      const testUser = await createTestUser({ username })
      const metrics = await getUserMetricsByAnyCached(username)

      expect(metrics).toBeDefined()
      expect(metrics).toMatchObject({
        __entity_type: 'user_metrics',
        id: testUser!.id,
      })
    })

    it('retrieves metrics by username (case insensitive)', async () => {
      const random = Math.random().toString(36).slice(2, 15)
      const username = `testuser${random}`
      const testUser = await createTestUser({ username: username.toLowerCase() })
      // Query with mixed case should still work due to LOWER() in SQL
      const metrics = await getUserMetricsByAnyCached(username.toUpperCase())

      expect(metrics).toBeDefined()
      expect(metrics?.id).toBe(testUser!.id)
    })

    it('returns null for non-existent UUID', async () => {
      const nonExistentId = 'ffffffff-ffff-ffff-ffff-ffffffffffff'
      const metrics = await getUserMetricsByAnyCached(nonExistentId)

      expect(metrics).toBeNull()
    })

    it('returns null for non-existent username', async () => {
      const nonExistentUsername = `nonexistent${Math.random().toString(36).slice(2, 15)}`
      const metrics = await getUserMetricsByAnyCached(nonExistentUsername)

      expect(metrics).toBeNull()
    })

    it('throws error for invalid identifier', async () => {
      await expect(getUserMetricsByAnyCached('invalid identifier!')).rejects.toThrow(
        /Invalid user identifier/,
      )
    })

    it('returns the posts this viewer can see and private profile counts when authorized', async () => {
      const fixture = await createUserProfileFixture({ suffix: `metrics-${Date.now()}` })

      const metrics = await getOwnerProfileMetricsCached(fixture.owner)

      expect(metrics).toMatchObject({
        count: {
          reviews: 1,
          discussions: 1,
          comments: 1,
          users_following: 1,
          users_followers: 1,
          topics_following: 1,
          rss_feeds_following: 1,
        },
        count_capped: {
          reviews: false,
          discussions: false,
          comments: false,
          users_following: false,
          users_followers: false,
          topics_following: false,
          rss_feeds_following: false,
          communities_member: false,
        },
        private_count: {
          topics_blocked: 1,
          topics_muted: 1,
          topics_viewed: 1,
          users_blocked: 1,
          users_muted: 1,
          rss_feed_items_saved: 1,
          rss_feed_items_viewed: 1,
        },
      })
    })

    it('excludes soft-deleted relation targets from private profile counts', async () => {
      const fixture = await createUserProfileFixture({ suffix: `metrics-dangling-${Date.now()}` })

      await softDeleteTopic(fixture.blockedTopic.id, fixture.owner.id)

      const metrics = await getOwnerProfileMetricsCached(fixture.owner)

      expect(metrics?.private_count?.topics_blocked).toBe(0)
    })

    it('includes rss_feeds_viewed in private counts', async () => {
      const feedViewer = await createTestUser()
      const feed = await insertTestRssFeedDirect({})
      await upsertRecentlyViewed('rss_feed', feed.id, null, feedViewer.id)

      const metrics = await getOwnerProfileMetricsCached(feedViewer)

      expect(metrics?.private_count?.rss_feeds_viewed).toBe(1)
    })
  })
})
