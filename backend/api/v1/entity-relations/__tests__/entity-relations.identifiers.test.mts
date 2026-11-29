import { beforeAll, describe, expect, it } from 'vitest'

import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
  insertTestTopic,
} from '@voucha/test-helpers'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'

import type { PrivateUser } from '@services/users/types'

const TOPIC_LOOKUP = 'getTopicsByReferenceBatch'

describe('entity relation identifiers', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  })

  async function insertTopic(label: string) {
    const suffix = crypto.randomUUID().slice(0, 8)
    const slug = `${label}-${suffix}`
    const id = await insertTestTopic({
      name: `${label} ${suffix}`,
      slug,
      topicType: 'card',
      createdById: user.id,
    })
    return { id, slug }
  }

  async function relateTopics(subject: { id: string }, object: { id: string }) {
    const request = createRequest()
    await request.authenticateAs(user)
    await request
      .post(`/api/v1/entity-relations/topic/${subject.id}/related/topic`)
      .send({ objectId: object.id })
      .expect(201)
  }

  describe('GET subject', () => {
    it('lists the same relations for a topic slug as for its id', async () => {
      const subject = await insertTopic('ident-subject')
      const object = await insertTopic('ident-object')
      await relateTopics(subject, object)

      const byId = await createRequest()
        .get(`/api/v1/entity-relations/topic/${subject.id}/related/topic?sort=best`)
        .expect(200)
      const bySlug = await createRequest()
        .get(`/api/v1/entity-relations/topic/${subject.slug}/related/topic?sort=best`)
        .expect(200)

      expect(byId.body.results).toHaveLength(1)
      expect(bySlug.body.results).toEqual(byId.body.results)
      expect(Object.values<{ subject_id: string }>(bySlug.body.entity_relations)).toEqual([
        expect.objectContaining({ subject_id: subject.id }),
      ])
    })

    it('answers 404 for an unknown slug instead of a database error', async () => {
      const response = await createRequest()
        .get(`/api/v1/entity-relations/topic/no-such-topic-${crypto.randomUUID()}/related/topic`)
        .expect(404)
      expect(response.body.message).toBe('Topic not found')
    })

    it('answers 404 for text that is neither a slug nor an id', async () => {
      await createRequest()
        .get(`/api/v1/entity-relations/topic/${encodeURIComponent('not a slug!')}/related/topic`)
        .expect(404)
    })

    it('answers 404 for a non-id subject of a type that only has ids', async () => {
      await createRequest()
        .get('/api/v1/entity-relations/rss_feed_item/not-an-id/category/topic')
        .expect(404)
    })

    it('makes no lookup for a UUID and one lookup for a slug', async () => {
      const subject = await insertTopic('ident-lookup')
      const request = createRequest()

      const byId = await captureScopedTestQueries(async () => {
        await request.get(`/api/v1/entity-relations/topic/${subject.id}/related/topic`).expect(200)
      })
      const bySlug = await captureScopedTestQueries(async () => {
        await request
          .get(`/api/v1/entity-relations/topic/${subject.slug}/related/topic`)
          .expect(200)
      })

      expect(byId.filter(query => query.text.includes(TOPIC_LOOKUP))).toHaveLength(0)
      expect(bySlug.filter(query => query.text.includes(TOPIC_LOOKUP))).toHaveLength(1)
    })

    it('resolves a username for a user subject and rejects a contact identifier', async () => {
      const viewer = await createTestUserDirect()
      const request = createRequest()
      await request.authenticateAs(viewer)
      await request
        .get(`/api/v1/entity-relations/user/${viewer.username}/category/topic`)
        .expect(200)
      await request
        .get(
          `/api/v1/entity-relations/user/${encodeURIComponent('someone@example.com')}/category/topic`,
        )
        .expect(422)
    })
  })

  describe('POST subject and object', () => {
    it('relates two topics named by slug in one lookup', async () => {
      const subject = await insertTopic('ident-post-subject')
      const object = await insertTopic('ident-post-object')
      const request = createRequest()
      await request.authenticateAs(user)

      let response: Awaited<ReturnType<typeof request.post>> | undefined
      const queries = await captureScopedTestQueries(async () => {
        response = await request
          .post(`/api/v1/entity-relations/topic/${subject.slug}/related/topic`)
          .send({ objectId: object.slug })
          .expect(201)
      })

      expect(response?.body.relation).toMatchObject({
        subject_id: subject.id,
        object_id: object.id,
      })
      expect(queries.filter(query => query.text.includes(TOPIC_LOOKUP))).toHaveLength(1)
    })

    it('answers 404 for an unknown object slug', async () => {
      const subject = await insertTopic('ident-post-missing')
      const request = createRequest()
      await request.authenticateAs(user)
      await request
        .post(`/api/v1/entity-relations/topic/${subject.id}/related/topic`)
        .send({ objectId: `no-such-topic-${crypto.randomUUID()}` })
        .expect(404)
    })

    it('keeps a bad entity type ahead of identifier resolution', async () => {
      const request = createRequest()
      await request.authenticateAs(user)
      await request
        .post('/api/v1/entity-relations/invalid-type/not-an-id/related/topic')
        .send({ objectId: 'also-not-an-id' })
        .expect(400)
    })
  })
})
