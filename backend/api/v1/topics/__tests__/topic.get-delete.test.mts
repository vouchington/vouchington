import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { paginationConfig } from '@services/pagination'
import { insertEntityRelation } from '@voucha/test-helpers/entities/entity-relations'
import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createTestUserWithAge,
  createTestTopic,
  insertTestTopic,
  relatePostToTopic,
  CONTRIBUTING_USER_AGE_MS,
} from '@voucha/test-helpers'
// Real, service-calling fixture (not the raw `@voucha/test-helpers` one) — this file waits on
// the exact original `processPostCreated` admission and terminal event for posts created
// through the actual `createPost` write path.
import { createPostWithEntityListenerCompletion as createTestPost } from '@voucha/test-helpers/entity-listener-posts'
import { invalidate } from '@services/entity-cache'
import { onceElectionVoteStatsCompleted } from '@voucha/test-helpers/election-vote-stats'

describe('topic', () => {
  describe('Topic Individual Routes', () => {
    describe('GET /api/v1/topics/:idOrSlug', () => {
      it('keeps hierarchy arrays and follows the child cursor', async () => {
        const user = await createTestUser()
        const topic = await createTestTopic({ user })
        const ids = []
        for (let i = 0; i < 2; i++) {
          const child = await createTestTopic({ user })
          ids.push(child.id)
          await insertEntityRelation('relation__topic__parent__topic', child.id, topic.id)
        }
        ids.sort()
        const restore = overrideDynamicConfigFieldsForTest(paginationConfig, { default_limit: 1 })
        try {
          const path = `/api/v1/topics/${topic.id}`
          const first = await createRequest().get(path).expect(200)
          expect(first.body).toMatchObject({
            topic_parents: [],
            topic_parents_total_count: 0,
            topic_children: [{ id: ids[0] }],
            topic_children_total_count: 2,
            topic_children_page_info: { has_next_page: true },
          })
          const after = first.body.topic_children_page_info.end_cursor
          const last = await createRequest().get(path).query({ children_after: after }).expect(200)
          expect(last.body).toMatchObject({
            topic_children: [{ id: ids[1] }],
            topic_children_total_count: 2,
            topic_children_page_info: { has_next_page: false, end_cursor: null },
          })
          await createRequest().get(path).query({ parents_after: after }).expect(400)
          await createRequest().get(path).query({ children_after: 'invalid' }).expect(400)
        } finally {
          restore()
        }
      })

      it('should return a topic by ID', async () => {
        const user = await createTestUser()
        const random = Math.random().toString(36).slice(2, 8)
        const topicId = await insertTestTopic({
          name: `Test Topic ${random}`,
          slug: `test-topic-get-${random}`,
          createdById: user!.id,
        })
        const request = createRequest()
        const response = await request.get(`/api/v1/topics/${topicId}`).expect(200)

        expect(response.body.topic.id).toBe(topicId)
        expect(response.body.topic.name).toBe(`Test Topic ${random}`)
        expect(Object.hasOwn(response.body.topic, 'logo_image_placement')).toBe(true)
        expect(Object.hasOwn(response.body.topic, 'hero_image_placement')).toBe(true)
        expect(response.body).toHaveProperty('topic_metrics')
        expect(response.body).toHaveProperty('topic_election')
        expect(response.body.topic_metrics).toHaveProperty('id', topicId)
        expect(response.body).toHaveProperty('html')
        expect(response.body).toHaveProperty('topic_categories')
        expect(Array.isArray(response.body.topic_categories)).toBe(true)
        expect(response.headers['cache-control']).toBe('public')
        expect(response.headers['vary']).toContain('Cookie')
        expect(response.headers['vary']).toContain('Authorization')
      })

      it('should return a topic by slug', async () => {
        const user = await createTestUser()
        const random = Math.random().toString(36).slice(2, 8)
        const slug = `test-topic-slug-${Math.random().toString(36).slice(2, 8)}`
        const topicName = `Test Topic Slug ${random}`
        const topicId = await insertTestTopic({
          name: topicName,
          slug,
          createdById: user!.id,
        })
        const request = createRequest()
        const response = await request.get(`/api/v1/topics/${slug}`).expect(200)

        expect(response.body.topic.id).toBe(topicId)
        expect(response.body.topic.name).toBe(topicName)
      })

      it('should return 404 for non-existent topic', async () => {
        const request = createRequest()
        await request.get('/api/v1/topics/00000000-0000-0000-0000-000000000000').expect(404)
      })

      it('returns public counts and auth-only viewer_count for restricted topic posts', async () => {
        const creator = await createTestUser()
        const viewer = await createTestUser()
        const topic = await createTestTopic({
          user: creator!,
          name: `Topic Counts ${crypto.randomUUID()}`,
          topic_type: 'topic',
        })

        const publicDiscussion = await createTestPost({
          user: creator!,
          title: `Public Discussion ${crypto.randomUUID()}`,
          markdown: 'public discussion',
          post_type: 'discussion',
        })
        await relatePostToTopic(creator!, publicDiscussion!, topic)

        const privateDiscussion = await createTestPost({
          user: creator!,
          title: `Private Discussion ${crypto.randomUUID()}`,
          markdown: 'private discussion',
          post_type: 'discussion',
          broadcast: 'users',
          privacy: 'private',
        })
        await relatePostToTopic(creator!, privateDiscussion!, topic)
        await invalidate.topic_metrics(topic.id)

        const anonRequest = createRequest()
        const anonResponse = await anonRequest.get(`/api/v1/topics/${topic.id}`).expect(200)
        expect(anonResponse.body.topic_metrics.count.discussions).toBe(1)
        expect(anonResponse.body.topic_metrics).not.toHaveProperty('viewer_count')
        expect(anonResponse.body.topic_metrics).not.toHaveProperty('viewer_count_capped')

        const authRequest = createRequest()
        await authRequest.authenticateAs(viewer!)
        const authResponse = await authRequest.get(`/api/v1/topics/${topic.id}`).expect(200)

        expect(authResponse.body.topic_metrics.count.discussions).toBe(1)
        expect(authResponse.body.topic_metrics.viewer_count).toEqual({
          discussions: 2,
          reviews: 0,
          experiences: 0,
        })
        expect(authResponse.body.topic_metrics.viewer_count).not.toHaveProperty('news')
        expect(authResponse.body.topic_metrics.viewer_count_capped).toEqual({
          discussions: false,
          reviews: false,
          experiences: false,
        })
        expect(authResponse.body.topic_metrics.viewer_count).not.toHaveProperty('count_capped')
      })

      it('returns the authenticated user topic vote in the consolidated payload', async () => {
        const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
        const random = Math.random().toString(36).slice(2, 8)
        const topicId = await insertTestTopic({
          name: `Topic Vote ${random}`,
          slug: `topic-vote-${random}`,
          createdById: user!.id,
        })
        const request = createRequest()
        await request.authenticateAs(user!)

        const initial = await request.get(`/api/v1/topics/${topicId}`).expect(200)
        await request
          .put(`/api/v1/topics/${initial.body.topic.id}/vote`)
          .send({ choice: 'like' })
          .expect(204)
        await onceElectionVoteStatsCompleted({ electionId: topicId, orderingKey: 'topic' })

        const response = await request.get(`/api/v1/topics/${topicId}`).expect(200)

        expect(response.body.topic_election?.votes_count_up).toBe(1)
        expect(response.body.election_vote).toMatchObject({
          entity_id: response.body.topic.id,
          user_id: user!.id,
          choice: 'like',
        })
      })
    })

    describe('DELETE /api/v1/topics/:idOrSlug', () => {
      it('returns 405 for authenticated users and does not delete the topic', async () => {
        const admin = await createTestUser({ administrator: true })

        const random = Math.random().toString(36).slice(2, 8)
        const topicId = await insertTestTopic({
          name: `To Delete ${random}`,
          slug: `to-delete-${random}`,
          createdById: admin!.id,
        })
        const request = createRequest()
        await request.authenticateAs(admin!)

        await request.delete(`/api/v1/topics/${topicId}`).expect('Allow', 'GET, PATCH').expect(405)
        await request.get(`/api/v1/topics/${topicId}`).expect(200)
      })

      it('should return 405 when not authenticated', async () => {
        const user = await createTestUser()
        const random = Math.random().toString(36).slice(2, 8)
        const topicId = await insertTestTopic({
          name: `Test Topic ${random}`,
          slug: `test-topic-delete-401-${random}`,
          createdById: user!.id,
        })
        const request = createRequest()
        await request.delete(`/api/v1/topics/${topicId}`).expect('Allow', 'GET, PATCH').expect(405)
      })

      it('should return 405 when user is authenticated but not admin', async () => {
        const creator = await createTestUser()
        const otherUser = await createTestUser()
        const random = Math.random().toString(36).slice(2, 8)
        const topicId = await insertTestTopic({
          name: `Test Topic ${random}`,
          slug: `test-topic-delete-403-${random}`,
          createdById: creator!.id,
        })
        const request = createRequest()
        await request.authenticateAs(otherUser!)

        await request.delete(`/api/v1/topics/${topicId}`).expect('Allow', 'GET, PATCH').expect(405)
      })
    })

    describe('removed routes', () => {
      it('returns 404 for GET /api/v1/topics/:idOrSlug/metrics', async () => {
        const user = await createTestUser()
        const random = Math.random().toString(36).slice(2, 8)
        const topicId = await insertTestTopic({
          name: `Test Topic ${random}`,
          slug: `test-topic-metrics-${random}`,
          createdById: user!.id,
        })
        const request = createRequest()
        await request.get(`/api/v1/topics/${topicId}/metrics`).expect(404)
      })
    })
  })
})
