import { beforeAll, describe, expect, it } from 'vitest'

import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
  insertTestPost,
  insertTestTopic,
} from '@voucha/test-helpers'
import { mergeTopicForTest } from '@voucha/test-helpers/entities/topics/deletion'
import { invalidateTestTopics } from '@voucha/test-helpers/entities/topics/invalidate'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { enableQueryCapture, stopTestQueryCapture } from '@voucha/test-helpers/query-capture'

import type { PrivateUser } from '@services/users/types'

const TOPIC_LOOKUP = 'getTopicsByAnyBatch'
const POST_LOOKUP = 'getPostsByAnyBatch'

/**
 * Reference lookups a route request ran. A request runs outside the test's async scope, so this
 * uses the global capture and keeps only statements that carry the given value, which no other
 * test in the shared fork shares.
 */
async function referenceLookupsFor(run: () => Promise<unknown>, value: string) {
  enableQueryCapture()
  try {
    await run()
    return stopTestQueryCapture().filter(
      query =>
        (query.text.includes(TOPIC_LOOKUP) || query.text.includes(POST_LOOKUP)) &&
        JSON.stringify(query.values).includes(value),
    )
  } finally {
    stopTestQueryCapture()
  }
}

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

    it('answers 404 for text that is neither a slug nor an id, which could still be a name', async () => {
      await createRequest()
        .get(`/api/v1/entity-relations/topic/${encodeURIComponent('not a slug!')}/related/topic`)
        .expect(404)
    })

    it('answers 422 for a non-id subject of a type that only has ids', async () => {
      await createRequest()
        .get('/api/v1/entity-relations/rss_feed_item/not-an-id/category/topic')
        .expect(422)
    })

    it('looks a topic up once by id or slug, and a post id not at all', async () => {
      const subject = await insertTopic('ident-lookup')
      // Another process's topic listing can cache this topic by id. Invalidating it blocks every
      // process from caching it again for a minute, so each lookup below reaches the database.
      await invalidateTestTopics(subject.id)
      const postId = await insertTestPost({
        title: 'Ident lookup post',
        slug: `ident-lookup-post-${crypto.randomUUID().slice(0, 8)}`,
        createdById: user.id,
        markdown: 'content',
      })
      const request = createRequest()
      const lookups = (path: string, value: string) =>
        referenceLookupsFor(async () => {
          await request.get(path).expect(200)
        }, value)

      expect(
        await lookups(`/api/v1/entity-relations/topic/${subject.id}/related/topic`, subject.id),
      ).toHaveLength(1)
      expect(
        await lookups(`/api/v1/entity-relations/topic/${subject.slug}/related/topic`, subject.slug),
      ).toHaveLength(1)
      expect(
        await lookups(`/api/v1/entity-relations/post/${postId}/category/topic`, postId),
      ).toHaveLength(0)
    })

    it('follows a merged topic id to the destination topic', async () => {
      const source = await insertTopic('ident-merged-source')
      const destination = await insertTopic('ident-merged-destination')
      const object = await insertTopic('ident-merged-object')
      await relateTopics(destination, object)
      await mergeTopicForTest(source.id, destination.id, user.id)

      const response = await createRequest()
        .get(`/api/v1/entity-relations/topic/${source.id}/related/topic`)
        .expect(200)
      expect(Object.values<{ subject_id: string }>(response.body.entity_relations)).toEqual([
        expect.objectContaining({ subject_id: destination.id }),
      ])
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
          `/api/v1/entity-relations/user/${encodeURIComponent('tests+identifier@voucha.ai')}/category/topic`,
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
      const lookups = await referenceLookupsFor(async () => {
        response = await request
          .post(`/api/v1/entity-relations/topic/${subject.slug}/related/topic`)
          .send({ objectId: object.slug })
          .expect(201)
      }, subject.slug)

      expect(response?.body.relation).toMatchObject({
        subject_id: subject.id,
        object_id: object.id,
      })
      // One statement carries both slugs, so the object slug rides in the same lookup.
      expect(lookups).toHaveLength(1)
      expect(JSON.stringify(lookups[0]!.values)).toContain(object.slug)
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
