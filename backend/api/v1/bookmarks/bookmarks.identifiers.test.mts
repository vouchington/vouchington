import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertTestTopic } from '@voucha/test-helpers'
import { invalidateTestTopics } from '@voucha/test-helpers/entities/topics/invalidate'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { enableQueryCapture, stopTestQueryCapture } from '@voucha/test-helpers/query-capture'
import type { PrivateUser } from '@services/users/types'

const REFERENCE_LOOKUPS = ['getTopicsByAnyBatch', 'getPublicUsersByAnyBatch']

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
        REFERENCE_LOOKUPS.some(name => query.text.includes(name)) &&
        JSON.stringify(query.values).includes(value),
    )
  } finally {
    stopTestQueryCapture()
  }
}

describe('bookmark routes - entity identifiers', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  async function insertTopic() {
    const suffix = crypto.randomUUID().slice(0, 8)
    const slug = `bookmark-ident-${suffix}`
    const id = await insertTestTopic({
      name: `Bookmark ident ${suffix}`,
      slug,
      createdById: user.id,
    })
    return { id, slug }
  }

  async function authenticatedRequest() {
    const request = createRequest()
    await request.authenticateAs(user)
    return request
  }

  it('follows, reads and unfollows a topic named by slug', async () => {
    const topic = await insertTopic()
    const request = await authenticatedRequest()

    await request.put(`/api/v1/bookmarks/topic/${topic.slug}/follow`).expect(200)
    const bySlug = await request.get(`/api/v1/bookmarks/topic/${topic.slug}`).expect(200)
    const byId = await request.get(`/api/v1/bookmarks/topic/${topic.id}`).expect(200)
    expect(bySlug.body.bookmarks.follow).toBe(true)
    expect(byId.body).toEqual(bySlug.body)

    await request.delete(`/api/v1/bookmarks/topic/${topic.slug}/follow`).expect(204)
    const after = await request.get(`/api/v1/bookmarks/topic/${topic.id}`).expect(200)
    expect(after.body.bookmarks.follow).toBeUndefined()
  })

  it('looks a topic up once by slug or by id', async () => {
    const topic = await insertTopic()
    // Another process's topic listing can cache this topic by id. Invalidating it blocks every
    // process from caching it again for a minute, so each lookup below reaches the database.
    await invalidateTestTopics(topic.id)
    const request = await authenticatedRequest()

    const bySlug = await referenceLookupsFor(async () => {
      await request.put(`/api/v1/bookmarks/topic/${topic.slug}/follow`).expect(200)
    }, topic.slug)
    const byId = await referenceLookupsFor(async () => {
      await request.get(`/api/v1/bookmarks/topic/${topic.id}`).expect(200)
    }, topic.id)

    expect(bySlug).toHaveLength(1)
    expect(byId).toHaveLength(1)
  })

  it('follows a user by username, and checks the user id with one active-user lookup', async () => {
    const target = await createTestUserDirect()
    const username = target.username!
    const request = await authenticatedRequest()

    const byId = await referenceLookupsFor(async () => {
      await request.put(`/api/v1/bookmarks/user/${target.id}/follow`).expect(200)
    }, target.id)
    expect(byId).toHaveLength(1)

    await request.delete(`/api/v1/bookmarks/user/${target.id}/follow`).expect(204)
    const byUsername = await referenceLookupsFor(async () => {
      await request.put(`/api/v1/bookmarks/user/${username}/follow`).expect(200)
    }, username)
    expect(byUsername).toHaveLength(1)

    const response = await request.get(`/api/v1/bookmarks/user/${target.id}`).expect(200)
    expect(response.body.bookmarks.follow).toBe(true)
  })

  it('answers 404 for an unknown slug and 422 for a contact identifier', async () => {
    const request = await authenticatedRequest()
    const missing = `no-such-topic-${crypto.randomUUID()}`

    for (const call of [
      () => request.get(`/api/v1/bookmarks/topic/${missing}`),
      () => request.put(`/api/v1/bookmarks/topic/${missing}/follow`),
      () => request.delete(`/api/v1/bookmarks/topic/${missing}/follow`),
    ]) {
      const response = await call().expect(404)
      expect(response.body.message).toBe('Topic not found')
    }
    await request
      .put(`/api/v1/bookmarks/user/${encodeURIComponent('tests+bookmark@voucha.ai')}/follow`)
      .expect(422)
  })

  it('answers 422 for a value no identifier form of the type accepts, and 404 for one that does', async () => {
    const request = await authenticatedRequest()

    // An RSS feed item has only its id, so any other value is malformed.
    await request.put('/api/v1/bookmarks/rss_feed_item/not-an-item-id/save').expect(422)
    // A username-shaped value is a valid user identifier that names nobody.
    await request
      .put(`/api/v1/bookmarks/user/nobody-${crypto.randomUUID().slice(0, 8)}/follow`)
      .expect(404)
    // A well-formed id that names no row passes the shape check and the entity guard answers.
    await request.put(`/api/v1/bookmarks/rss_feed_item/${crypto.randomUUID()}/save`).expect(404)
  })
})
