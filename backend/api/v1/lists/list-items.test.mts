import { describe, it, expect, beforeAll } from 'vitest'
import { measureRequest } from '@voucha/test-helpers/api/request-query-profile'
import { saveTestListPost, setTestListVisibility } from '@voucha/test-helpers/entities/lists'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createTestTopic,
  createTestRssFeedWithTiming,
  createTestRssFeedItemWithUrl,
  insertTestList,
  insertTestListRssFeedItem,
  createRandomString,
  insertTestPost,
  insertTestTopic,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

describe('GET /api/v1/lists/:id/items', () => {
  let user: PrivateUser
  let publicListId: string
  let privateListId: string
  let postId: string

  beforeAll(async () => {
    user = await createTestUser()

    await insertTestTopic({
      name: `Items Route Topic ${createRandomString(8)}`,
      slug: `items-route-topic-${createRandomString(8)}`,
      createdById: user.id,
    })
    postId = await insertTestPost({
      title: `Items Route Post ${createRandomString(8)}`,
      slug: `items-route-post-${createRandomString(8)}`,
      createdById: user.id,
      markdown: 'content',
    })

    const request = createRequest()
    await request.authenticateAs(user)

    const r1 = await request
      .post('/api/v1/lists')
      .set('Content-Type', 'application/json')
      .send({ name: `ItemsPublic ${createRandomString(8)}`, visibility: 'public' })
    publicListId = r1.body.list.id

    const r2 = await request
      .post('/api/v1/lists')
      .set('Content-Type', 'application/json')
      .send({ name: `ItemsPrivate ${createRandomString(8)}`, visibility: 'private' })
    privateListId = r2.body.list.id

    await request
      .post(`/api/v1/lists/${publicListId}/items/posts`)
      .set('Content-Type', 'application/json')
      .send({ post_id: postId })
  })

  it('returns items for a public list without auth', async () => {
    const request = createRequest()
    const measured = await measureRequest(id =>
      request
        .get(`/api/v1/lists/${publicListId}/items`)
        .set('x-test-profile', id)
        .expect(200)
        .expect(response => {
          expect(response.body.list).toMatchObject({ id: publicListId, visibility: 'public' })
          expect(response.body).toHaveProperty('page_info')
          const items = Object.values(response.body.list_items) as Array<{ entity_id: string }>
          expect(items.map(item => item.entity_id)).toEqual([postId])
        }),
    )
    expect(measured.annotations.filter(name => name === 'fetchListById')).toHaveLength(1)
    expect(measured.annotations).not.toContain('getListProvenanceFacts')
  })

  it('returns an unlisted header once and checks access again on continuation', async () => {
    const list = await insertTestList({
      ownerUserId: user.id,
      name: 'Link-only reading',
      provenance: { createdVia: 'api', oauthClientId: null },
      visibility: 'unlisted',
    })
    const second = await insertTestPost({
      createdById: user.id,
      title: 'Second',
      slug: `second-${createRandomString(8)}`,
      markdown: 'Second',
    })
    await saveTestListPost(list.id, postId)
    await saveTestListPost(list.id, second)
    const request = createRequest()
    const path = `/api/v1/lists/${list.id}/items`
    const first = await request.get(path).query({ limit: 1 }).expect(200)
    expect(first.body.list).toMatchObject({
      visibility: 'unlisted',
      provenance: { via: 'api', app: null },
    })
    expect(first.body.list).not.toHaveProperty('staff_provenance')
    expect(first.body.list).not.toHaveProperty('created_via_oauth_client_id')
    const after = first.body.page_info.end_cursor
    expect(after).toBeTruthy()
    const next = await request.get(path).query({ after }).expect(200)
    expect(next.body).not.toHaveProperty('list')
    expect(next.body.results).toHaveLength(1)
    await setTestListVisibility(list.id, 'private')
    await request.get(path).query({ after }).expect(404)
  })

  it('hydrates both election maps on the first read of a mixed list', async () => {
    // Use fresh entities so a preceding feed request cannot warm either election cache.
    const list = await insertTestList({ ownerUserId: user.id, name: 'Mixed', visibility: 'public' })
    const post = await insertTestPost({
      createdById: user.id,
      title: 'Discussion',
      slug: `discussion-${list.id}`,
      markdown: 'A related discussion',
    })
    const feed = await createTestRssFeedWithTiming((await createTestTopic()).id)
    const item = await createTestRssFeedItemWithUrl(feed)
    const reader = createRequest()
    await reader.authenticateAs(user)
    await reader.post(`/api/v1/lists/${list.id}/items/posts`).send({ post_id: post }).expect(201)
    await insertTestListRssFeedItem({ listId: list.id, rssFeedItemId: item.id })
    const page = await reader.get(`/api/v1/lists/${list.id}/items`).expect(200)
    expect(page.body.post_elections[post]).toMatchObject({ id: post })
    expect(page.body.rss_feed_item_elections[item.id]).toMatchObject({ id: item.id })
  })

  it('returns 404 for private list without auth', async () => {
    const request = createRequest()
    await request.get(`/api/v1/lists/${privateListId}/items`).expect(404)
  })

  it('returns items for owner accessing private list', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request.get(`/api/v1/lists/${privateListId}/items`).expect(200)
    expect(Array.isArray(response.body.results)).toBe(true)
  })

  it('filters by media_type query param', async () => {
    const request = createRequest()
    const response = await request
      .get(`/api/v1/lists/${publicListId}/items`)
      .query({ media_type: 'video' })
      .expect(200)
    // No video items, so results should be empty
    expect(response.body.results).toHaveLength(0)
  })

  it('accepts read=true query param for authenticated owner', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request
      .get(`/api/v1/lists/${publicListId}/items`)
      .query({ read: 'true' })
      .expect(200)
    // No items marked read, so results should be empty
    expect(response.body.results).toHaveLength(0)
  })

  it('accepts read=false query param and returns unread items for authenticated owner', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request
      .get(`/api/v1/lists/${publicListId}/items`)
      .query({ read: 'false' })
      .expect(200)
    // Post is unread, so it should appear
    const items = Object.values(response.body.list_items) as Array<{ entity_id: string }>
    const found = items.find(i => i.entity_id === postId)
    expect(found).toBeDefined()
  })
})
