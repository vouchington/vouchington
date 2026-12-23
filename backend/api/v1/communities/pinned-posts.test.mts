import { makeTestPostPrivate, setTestPostMarkdown } from '@voucha/test-helpers/post-write-context'
import { caches } from '@services/entity-cache/caches'
import { getAnonymousCacheGeneration } from '@services/entity-cache/anonymous-cache-generation'
import { countCapturedQueriesByAnnotation } from '@voucha/test-helpers/query-capture'
import { captureAnonymousRoutePair } from '@voucha/test-helpers/api/capture-route-queries'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { callRejectedMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { getPinnedPostIds, setPinnedPosts } from '@services/communities/publications/pinned'
import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  archiveTestCommunity,
  createTestUser,
  insertTestCommunityMember,
  createRandomString,
  setPostVotesScoreUp,
  getTestPostReviewVersion,
} from '@voucha/test-helpers'
import {
  createCommunityPostFixture,
  createCommunityWithApprovedPosts,
} from '@voucha/test-helpers/services/posts/test-support'
import { approvePublication } from '@services/communities/publications/moderate'
import type { PrivateUser } from '@services/users/types'

function assertPinConflict(text: string) {
  expect(JSON.parse(text)).toMatchObject({ error: { status: 409, code: 'CONFLICT' } })
}

describe('Community Pinned Posts Routes', () => {
  let owner: PrivateUser
  let regularUser: PrivateUser

  beforeAll(async () => {
    const [o, r] = await Promise.all([createTestUser(), createTestUser()])
    owner = o!
    regularUser = r!
  })

  describe('GET /api/v1/communities/:slug/pinned-posts', () => {
    it('returns empty pinned_posts for community with no pins', async () => {
      const { community } = await createCommunityWithApprovedPosts(owner, 0)
      const request = createRequest()
      const response = await request
        .get(`/api/v1/communities/${community.slug}/pinned-posts`)
        .expect(200)
      expect(response.body.pinned_posts).toEqual([])
    })

    it('returns pins in order after PUT', async () => {
      const { community, postIds } = await createCommunityWithApprovedPosts(owner, 2)
      const request = createRequest()
      await request.authenticateAs(owner!)
      await request
        .put(`/api/v1/communities/${community.slug}/pinned-posts`)
        .set('Content-Type', 'application/json')
        .send({ post_ids: postIds })
        .expect(200)

      const getRequest = createRequest()
      const response = await getRequest
        .get(`/api/v1/communities/${community.slug}/pinned-posts`)
        .expect(200)
      expect(response.body.pinned_posts).toHaveLength(2)
      expect(response.body.pinned_posts[0].post_id).toBe(postIds[0])
      expect(response.body.pinned_posts[1].post_id).toBe(postIds[1])
    })
  })

  describe('PUT /api/v1/communities/:slug/pinned-posts', () => {
    it.each(['REST', 'MCP'])(
      'reports a conflict to the losing %s replacement from empty',
      async surface => {
        const { community, postIds } = await createCommunityWithApprovedPosts(owner, 3)
        const request = createRequest()
        await request.authenticateAs(owner)
        const winner = createRequest()
        await winner.authenticateAs(owner)
        const path = `/api/v1/communities/${community.slug}/pinned-posts`
        // Cover a position collision and a duplicate post in the first slot.
        const post_ids = surface === 'REST' ? postIds.slice(1) : postIds.slice(0, 2)
        // Both replacements see an empty list. Commit the other request after
        // our DELETE so position zero is occupied when this request inserts.
        const restore = afterPostgresTransactionQueryForTest(
          'setPinnedPosts:delete',
          values => values[0] === community.id,
          async () => {
            await winner
              .put(path)
              .send({ post_ids: [postIds[0]] })
              .expect(200)
          },
        )
        try {
          if (surface === 'REST') {
            await request.put(path).send({ post_ids }).expect(409)
          } else {
            const moderator = await createTestPlusMcpCaller()
            await insertTestCommunityMember({
              communityId: community.id,
              userId: moderator.id,
              role: 'moderator',
            })
            const text = await callRejectedMcpTool(
              moderator,
              'update_community_moderation',
              optionArgs('set_pinned_posts', { community: community.slug, post_ids }),
              ['community-moderation:read', 'community-moderation:write'],
            )
            assertPinConflict(text)
          }
        } finally {
          restore()
        }
        expect(await getPinnedPostIds(community.id, owner)).toEqual([postIds[0]])
      },
    )

    it('returns 403 for regular member', async () => {
      const { community } = await createCommunityWithApprovedPosts(owner, 0)
      await insertTestCommunityMember({
        communityId: community.id,
        userId: regularUser!.id,
        role: 'member',
      })
      const request = createRequest()
      await request.authenticateAs(regularUser!)
      await request
        .put(`/api/v1/communities/${community.slug}/pinned-posts`)
        .set('Content-Type', 'application/json')
        .send({ post_ids: [] })
        .expect(403)
    })

    it('returns 200 and sets pins as moderator', async () => {
      const { community, postIds } = await createCommunityWithApprovedPosts(owner, 2)
      const request = createRequest()
      await request.authenticateAs(owner!)
      const response = await request
        .put(`/api/v1/communities/${community.slug}/pinned-posts`)
        .set('Content-Type', 'application/json')
        .send({ post_ids: [postIds[0]!] })
        .expect(200)
      expect(response.body.pinned_posts).toHaveLength(1)
      expect(response.body.pinned_posts[0].post_id).toBe(postIds[0])
    })

    it('returns 422 for more than 3 posts', async () => {
      const { community, postIds } = await createCommunityWithApprovedPosts(owner, 3)
      const random = createRandomString(8)
      const extraPostObj = await createCommunityPostFixture(owner!, community.id, {
        title: `Extra Post ${random}`,
        markdown: 'content',
      })
      const extraPost = extraPostObj.id
      await approvePublication(owner!, community.id, extraPost, {
        reviewVersion: await getTestPostReviewVersion(extraPost),
      })

      const request = createRequest()
      await request.authenticateAs(owner!)
      await request
        .put(`/api/v1/communities/${community.slug}/pinned-posts`)
        .set('Content-Type', 'application/json')
        .send({ post_ids: [...postIds, extraPost] })
        .expect(422)
    })
  })

  describe('GET /api/v1/communities/:slug/posts (feed with pins)', () => {
    it('reuses public pins and post IDs only for anonymous readers', async () => {
      const { community, postIds } = await createCommunityWithApprovedPosts(owner, 2)
      const setRequest = createRequest()
      await setRequest.authenticateAs(owner!)
      await setRequest
        .put(`/api/v1/communities/${community.slug}/pinned-posts`)
        .set('Content-Type', 'application/json')
        .send({ post_ids: [postIds[0]!] })
        .expect(200)

      const path = `/api/v1/communities/${community.slug}/posts`
      const { cold, warm } = await captureAnonymousRoutePair(path)
      expect(cold.response.body.pinned_post_ids).toEqual([postIds[0]])
      expect(warm.response.body.pinned_post_ids).toEqual([postIds[0]])
      expect(warm.response.body.results).toEqual([{ __entity_type: 'post', id: postIds[1] }])
      for (const annotation of ['getPinnedPosts', 'buildPostSearchQuery']) {
        expect(countCapturedQueriesByAnnotation(cold.queries, annotation)).toBe(1)
        expect(countCapturedQueriesByAnnotation(warm.queries, annotation)).toBe(0)
      }

      await setRequest
        .put(`/api/v1/communities/${community.slug}/pinned-posts`)
        .send({ post_ids: [postIds[1]!] })
        .expect(200)
      const signedIn = await setRequest.get(path).expect(200)
      expect(signedIn.body.pinned_post_ids).toEqual([postIds[1]])
      expect(signedIn.body.results).toEqual([{ __entity_type: 'post', id: postIds[0] }])
    })

    it('keeps approved posts visible in an archived public community', async () => {
      const { community, postIds } = await createCommunityWithApprovedPosts(owner, 1)
      await archiveTestCommunity({ communityId: community.id, archivedById: owner.id })
      const response = await createRequest()
        .get(`/api/v1/communities/${community.slug}/posts`)
        .expect(200)
      expect(response.body.results).toEqual([{ __entity_type: 'post', id: postIds[0] }])
      expect(response.body.posts[postIds[0]!].id).toBe(postIds[0])
    })

    it('drops stale pins and results when refreshed posts are private', async () => {
      const { community, postIds } = await createCommunityWithApprovedPosts(owner, 2)
      await setPinnedPosts(owner, community.id, [postIds[0]!])
      const path = `/api/v1/communities/${community.slug}/posts`
      const request = createRequest()
      const first = await request.get(path).expect(200)
      expect(first.body.pinned_post_ids).toEqual([postIds[0]])
      expect(first.body.results).toEqual([{ __entity_type: 'post', id: postIds[1] }])
      await Promise.all(
        postIds.map(async id => {
          await makeTestPostPrivate(id)
          await setTestPostMarkdown(id, 'New private body')
        }),
      )
      await caches.posts.invalidateCacheGetByAny(...postIds)
      const warm = await request.get(path).expect(200)
      expect(warm.text).not.toContain('New private body')

      // Expire only the body snapshots, leaving both cached ID lists in place.
      const generation = await getAnonymousCacheGeneration()
      await caches.anonymous_post_snapshots.invalidateCacheGetByAny(
        ...postIds.map(id => `${generation}:community:${id}`),
      )
      const after = await request.get(path).expect(200)
      expect(after.body.pinned_post_ids).toEqual([])
      expect(after.body.results).toEqual([])
      expect(after.body.posts).toEqual({})
      expect(after.body.posts_metrics).toEqual({})
    })

    it('accepts sort=hot for community posts', async () => {
      const { community, postIds } = await createCommunityWithApprovedPosts(owner, 2)
      await setPostVotesScoreUp(postIds[0]!, 1)
      await setPostVotesScoreUp(postIds[1]!, 100)

      const request = createRequest()
      const response = await request
        .get(`/api/v1/communities/${community.slug}/posts?sort=hot`)
        .expect(200)

      const resultIds = response.body.results.map((r: { id: string }) => r.id)
      expect(resultIds[0]).toBe(postIds[1])
    })

    it('excludes pinned posts from paginated results', async () => {
      const { community, postIds } = await createCommunityWithApprovedPosts(owner, 2)
      const setRequest = createRequest()
      await setRequest.authenticateAs(owner!)
      await setRequest
        .put(`/api/v1/communities/${community.slug}/pinned-posts`)
        .set('Content-Type', 'application/json')
        .send({ post_ids: [postIds[0]!] })
        .expect(200)

      const request = createRequest()
      const response = await request.get(`/api/v1/communities/${community.slug}/posts`).expect(200)
      const resultIds = response.body.results.map((r: { id: string }) => r.id)
      expect(resultIds).not.toContain(postIds[0])
    })

    it('returns empty pinned_post_ids on subsequent pages', async () => {
      const { community, postIds } = await createCommunityWithApprovedPosts(owner, 3)
      // Pin one post
      const setRequest = createRequest()
      await setRequest.authenticateAs(owner!)
      await setRequest
        .put(`/api/v1/communities/${community.slug}/pinned-posts`)
        .set('Content-Type', 'application/json')
        .send({ post_ids: [postIds[0]!] })
        .expect(200)

      // Get first page with limit=1 to get a real cursor
      const firstRequest = createRequest()
      const firstResponse = await firstRequest
        .get(`/api/v1/communities/${community.slug}/posts?limit=1`)
        .expect(200)
      expect(firstResponse.body.pinned_post_ids).toContain(postIds[0])

      const cursor = firstResponse.body.page_info?.end_cursor
      if (!cursor) return // skip if no next page

      // Get next page via cursor
      const nextRequest = createRequest()
      const nextResponse = await nextRequest
        .get(`/api/v1/communities/${community.slug}/posts?after=${cursor}`)
        .expect(200)
      expect(nextResponse.body.pinned_post_ids).toEqual([])
    })
  })
})
