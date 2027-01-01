import { it, expect, describe, beforeAll } from 'vitest'
import { getOwnerProfileMetricsCached } from './metrics-owner-cache.mts'
import { getUserMetricsByAnyCached } from './metrics.mts'
import {
  createTestUser,
  createUserProfileFixture,
  insertEntityRelation,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers'
import { softDeleteTopic } from '../../test-helpers/entities/topics/deletion.mts'
import { upsertRecentlyViewed } from '@services/recently-viewed'
import type { PrivateUser } from '@services/users/types'
import { updateUserFields } from '@services/users/update-fields'

function everyList(visible: boolean) {
  return {
    users_following: visible,
    users_followers: visible,
    topics_following: visible,
    rss_feeds_following: visible,
    communities_member: visible,
    shares: visible,
    vouched_links: visible,
  }
}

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

    it('zeros privacy-restricted collection counts for anonymous and unrelated viewers', async () => {
      const fixture = await createUserProfileFixture({
        suffix: `metrics-restricted-${Date.now()}`,
      })
      const stranger = await createTestUser()
      if (!stranger) throw new Error('Failed to create stranger')
      await insertEntityRelation(
        'relation__user__follow__post',
        fixture.owner.id,
        fixture.discussion.id,
      )
      await updateUserFields(fixture.owner.id, {
        follows_visibility: 'nobody',
        followers_visibility: 'nobody',
        topic_follows_visibility: 'nobody',
        rss_feed_follows_visibility: 'nobody',
        community_memberships_visibility: 'nobody',
        shares_visibility: 'nobody',
        likes_visibility: 'nobody',
      })

      const anonymousMetrics = await getUserMetricsByAnyCached(fixture.owner.id)
      const strangerMetrics = await getUserMetricsByAnyCached(fixture.owner.id, stranger)

      for (const metrics of [anonymousMetrics, strangerMetrics]) {
        expect(metrics?.count).toMatchObject({
          users_following: 0,
          users_followers: 0,
          topics_following: 0,
          rss_feeds_following: 0,
        })
        expect(metrics?.lists_visible).toEqual(everyList(false))
      }
      expect((await getOwnerProfileMetricsCached(fixture.owner))?.lists_visible).toEqual(
        everyList(true),
      )
    })

    it('returns actual collection counts to owners and authorized follower audiences', async () => {
      const fixture = await createUserProfileFixture({
        suffix: `metrics-audiences-${Date.now()}`,
      })
      await insertEntityRelation(
        'relation__user__follow__post',
        fixture.owner.id,
        fixture.discussion.id,
      )
      await updateUserFields(fixture.owner.id, {
        follows_visibility: 'followers',
        followers_visibility: 'followers',
        topic_follows_visibility: 'followers',
        rss_feed_follows_visibility: 'followers',
        community_memberships_visibility: 'followers',
        shares_visibility: 'followers',
        likes_visibility: 'followers',
      })

      const ownerMetrics = await getOwnerProfileMetricsCached(fixture.owner)
      const followerMetrics = await getUserMetricsByAnyCached(fixture.owner.id, fixture.follower)

      expect(ownerMetrics?.count).toMatchObject({
        users_following: 1,
        users_followers: 1,
        topics_following: 1,
        rss_feeds_following: 1,
      })
      expect(followerMetrics?.count).toMatchObject({
        users_following: 1,
        users_followers: 1,
        topics_following: 1,
        rss_feeds_following: 1,
      })
      expect(followerMetrics?.lists_visible).toEqual(everyList(true))
      const anonymousMetrics = await getUserMetricsByAnyCached(fixture.owner.id)
      expect(anonymousMetrics?.lists_visible).toEqual(everyList(false))

      await insertEntityRelation(
        'relation__user__follow__user',
        fixture.owner.id,
        fixture.follower.id,
      )
      await updateUserFields(fixture.owner.id, {
        follows_visibility: 'mutual_followers',
        followers_visibility: 'mutual_followers',
        topic_follows_visibility: 'mutual_followers',
        rss_feed_follows_visibility: 'mutual_followers',
      })

      const mutualFollowerMetrics = await getUserMetricsByAnyCached(
        fixture.owner.id,
        fixture.follower,
      )
      expect(mutualFollowerMetrics?.count).toMatchObject({
        users_following: 2,
        users_followers: 1,
        topics_following: 1,
        rss_feeds_following: 1,
      })
    })

    it('reports each list by its own setting', async () => {
      const owner = await createTestUser()
      await updateUserFields(owner.id, {
        follows_visibility: 'nobody',
        community_memberships_visibility: 'users',
      })

      const anonymousMetrics = await getUserMetricsByAnyCached(owner.id)
      const signedInMetrics = await getUserMetricsByAnyCached(owner.id, user)

      expect(anonymousMetrics?.lists_visible).toEqual({
        ...everyList(true),
        users_following: false,
        communities_member: false,
      })
      expect(signedInMetrics?.lists_visible).toEqual({
        ...everyList(true),
        users_following: false,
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
