import { describe, expect, it } from 'vitest'
import { valkeyEvents } from 'valkyries'

import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createUserProfileFixture,
  insertTestBlueskyLinkedAccount,
  safeUsername,
} from '@voucha/test-helpers'

import { caches } from '@services/entity-cache/caches'

function watchCacheSet(cacheName: string, key: string): { done: Promise<void>; stop: () => void } {
  let stop = () => {}
  const done = new Promise<void>(resolve => {
    const onSet = (event: { cacheName: string; keys: string[] }) => {
      if (event.cacheName !== cacheName || !event.keys.includes(key)) return
      stop()
      resolve()
    }
    stop = () => {
      valkeyEvents.off('cache:set', onSet)
    }
    valkeyEvents.on('cache:set', onSet)
  })
  return { done, stop }
}

describe('Users API Routes', () => {
  describe('GET /api/v1/users/:idOrSlug', () => {
    it('should return private data for authenticated self request by ID', async () => {
      const username = safeUsername('users-private')
      const user = await createTestUser({ username })
      const request = createRequest()
      await request.authenticateAs(user!)

      const response = await request.get(`/api/v1/users/${user!.id}`).expect(200)

      expect(response.body.user.id).toBe(user!.id)
      expect(response.body.user.email_address).toBeDefined()
      const uppercaseIdResponse = await request
        .get(`/api/v1/users/${user.id.toUpperCase()}`)
        .expect(200)
      expect(uppercaseIdResponse.body.user.email_address).toBe(response.body.user.email_address)
      expect(response.headers['cache-control'] || '').not.toContain('public')
    })

    it('should return private data for authenticated self request by username', async () => {
      const username = safeUsername('users-private-username')
      const user = await createTestUser({ username })
      const request = createRequest()
      await request.authenticateAs(user!)

      const response = await request.get(`/api/v1/users/${username}`).expect(200)

      expect(response.body.user.id).toBe(user!.id)
      expect(response.body.user.email_address).toBeDefined()
      expect(response.headers['cache-control'] || '').not.toContain('public')
    })

    it('should return public data for authenticated non-self request', async () => {
      const requester = await createTestUser({ username: safeUsername('users-requester') })
      const target = await createTestUser({ username: safeUsername('users-target') })
      const request = createRequest()
      await request.authenticateAs(requester!)

      const response = await request.get(`/api/v1/users/${target!.username}`).expect(200)

      expect(response.body.user.id).toBe(target!.id)
      expect(response.body.user.email_address).toBeUndefined()
    })

    it('should include viewer-visible and private metrics for self requests', async () => {
      const fixture = await createUserProfileFixture()
      const request = createRequest()
      await request.authenticateAs(fixture.owner)

      const response = await request.get(`/api/v1/users/${fixture.owner.username}`).expect(200)

      expect(response.body.user_metrics).toMatchObject({
        id: fixture.owner.id,
        count: {
          reviews: 1,
          discussions: 1,
          comments: 1,
          users_following: 1,
          users_followers: 1,
          topics_following: 1,
          rss_feeds_following: 1,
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

    it('should omit private counts for non-owner requests', async () => {
      const fixture = await createUserProfileFixture()
      const requester = await createTestUser({ username: safeUsername('users-requester') })
      const request = createRequest()
      await request.authenticateAs(requester!)

      const response = await request.get(`/api/v1/users/${fixture.owner.username}`).expect(200)

      expect(response.body.user_metrics.count.users_followers).toBe(1)
      expect(response.body.user_metrics.private_count).toBeUndefined()
    })

    it('should include private counts for administrators viewing another user', async () => {
      const fixture = await createUserProfileFixture()
      const request = createRequest()
      await request.authenticateAs(fixture.admin)

      const response = await request.get(`/api/v1/users/${fixture.owner.username}`).expect(200)

      expect(response.body.user_metrics.private_count).toMatchObject({
        topics_blocked: 1,
        users_blocked: 1,
        rss_feed_items_saved: 1,
      })
    })

    it('should populate the public user metrics cache for anonymous requests', async () => {
      const user = await createTestUser({ username: safeUsername('users-cache') })
      const request = createRequest()
      const cached = watchCacheSet(caches.user_metrics.prefix, user!.id.toLowerCase())

      try {
        const response = await request.get(`/api/v1/users/${user!.username!}`).expect(200)
        await cached.done

        const byId = (await caches.user_metrics.get(user!.id)) as Record<string, unknown>

        expect(byId.id).toBe(user!.id)
        expect(byId.viewer_count).toBeUndefined()
        expect(byId.private_count).toBeUndefined()
        expect(response.headers['cache-control']).toBe('public')
        expect(response.headers['vary']).toContain('Cookie')
        expect(response.headers['vary']).toContain('Authorization')
      } finally {
        cached.stop()
      }
    })

    it('should include profile_links array in the response', async () => {
      const user = await createTestUser({ username: safeUsername('users-profile-links') })
      const request = createRequest()

      const response = await request.get(`/api/v1/users/${user!.username!}`).expect(200)

      expect(Array.isArray(response.body.profile_links)).toBe(true)
    })

    it('should show a verified Bluesky account to every viewer', async () => {
      const user = await createTestUser({ username: safeUsername('users-bluesky') })
      const linked = await insertTestBlueskyLinkedAccount({
        userId: user!.id,
        handle: 'users-bluesky.bsky.social',
      })
      const anonymous = createRequest()
      const owner = createRequest()
      await owner.authenticateAs(user!)

      for (const response of await Promise.all(
        [anonymous, owner].map(viewer =>
          viewer.get(`/api/v1/users/${user!.username!}`).expect(200),
        ),
      )) {
        expect(response.body.bluesky_account).toEqual({
          did: linked.bluesky_did,
          handle: 'users-bluesky.bsky.social',
        })
      }
    })

    it('should include the user_vouch_election sidecar for admin viewers', async () => {
      const fixture = await createUserProfileFixture()
      const request = createRequest()
      await request.authenticateAs(fixture.admin)

      const response = await request.get(`/api/v1/users/${fixture.owner.username}`).expect(200)

      expect(response.body).toHaveProperty('user_vouch_election')
    })

    it('should omit the user_vouch_election sidecar for non-admin viewers', async () => {
      const fixture = await createUserProfileFixture()
      const requester = await createTestUser({
        username: safeUsername('users-non-admin'),
      })
      const request = createRequest()
      await request.authenticateAs(requester!)

      const response = await request.get(`/api/v1/users/${fixture.owner.username}`).expect(200)

      expect(response.body.user_vouch_election).toBeUndefined()
    })
  })
})
