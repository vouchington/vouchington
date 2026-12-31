import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createRandomString,
  insertTestList,
  setTestListVisibility,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

describe('GET /api/v1/lists', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('returns 200 with empty results for new user', async () => {
    const newUser = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(newUser)
    const response = await request.get('/api/v1/lists').expect(200)
    expect(Array.isArray(response.body.results)).toBe(true)
    expect(response.body).toHaveProperty('page_info')
    expect(response.body).toHaveProperty('lists')
  })

  it('returns lists for authenticated user', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const name = `API List ${createRandomString(8)}`
    await request
      .post('/api/v1/lists')
      .set('Content-Type', 'application/json')
      .send({ name })
      .expect(201)
    const response = await request.get('/api/v1/lists').expect(200)
    expect(response.body.results.length).toBeGreaterThanOrEqual(1)
  })
})

describe('GET /api/v1/lists/following', () => {
  it('advances through unavailable follows without losing the next public list', async () => {
    const owner = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    const makeList = () =>
      insertTestList({ ownerUserId: owner.id, name: createRandomString(8), visibility: 'public' })
    const ids = [(await makeList()).id, (await makeList()).id].toSorted()
    const [older, newer] = ids
    await request.put(`/api/v1/bookmarks/list/${older}/follow`).expect(200)
    await request.put(`/api/v1/bookmarks/list/${newer}/follow`).expect(200)
    await setTestListVisibility(newer!, 'private')
    const first = await request.get('/api/v1/lists/following?limit=1').expect(200)
    expect(first.body.results).toEqual([])
    expect(first.body.unavailable_list_ids).toEqual([newer])
    expect(first.body.page_info.has_next_page).toBe(true)
    const last = await request
      .get(
        `/api/v1/lists/following?limit=1&after=${encodeURIComponent(first.body.page_info.end_cursor)}`,
      )
      .expect(200)
    expect(last.body.results).toEqual([{ __entity_type: 'list', id: older }])
    expect(last.body.unavailable_list_ids).toEqual([])
    expect(last.body.page_info.has_next_page).toBe(false)
  })

  it('returns followed public lists and hides them while their visibility is not public', async () => {
    const owner = await createTestUser()
    const follower = await createTestUser()
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: `Followed ${createRandomString(8)}`,
      visibility: 'public',
    })
    const request = createRequest()
    await request.authenticateAs(follower)
    await request.put(`/api/v1/bookmarks/list/${list.id}/follow`).expect(200)

    const followed = await request.get('/api/v1/lists/following').expect(200)
    expect(followed.body.results).toEqual([{ __entity_type: 'list', id: list.id }])
    expect(followed.body.lists[list.id].name).toBe(list.name)

    await setTestListVisibility(list.id, 'unlisted')
    const hidden = await request.get('/api/v1/lists/following').expect(200)
    expect(hidden.body.results).toEqual([])
    expect(hidden.body.unavailable_list_ids).toEqual([list.id])
    expect(hidden.body.lists).toEqual({})
  })
})

describe('POST /api/v1/lists', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('creates a list', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const name = `Create Test ${createRandomString(8)}`
    const response = await request
      .post('/api/v1/lists')
      .set('Content-Type', 'application/json')
      .send({ name })
      .expect(201)
    expect(response.body.list.name).toBe(name)
    expect(response.body.list.visibility).toBe('private')
  })

  it('creates a list with visibility and description', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const name = `Public List ${createRandomString(8)}`
    const response = await request
      .post('/api/v1/lists')
      .set('Content-Type', 'application/json')
      .send({ name, description: 'desc', visibility: 'public' })
      .expect(201)
    expect(response.body.list.visibility).toBe('public')
    expect(response.body.list.description).toBe('desc')
  })

  it('returns 422 when name missing', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request.post('/api/v1/lists').set('Content-Type', 'application/json').send({}).expect(422)
  })

  it('returns 415 when Content-Type is not json', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request.post('/api/v1/lists').send('name=test').expect(415)
  })

  it('returns 422 when name exceeds 255 characters', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request
      .post('/api/v1/lists')
      .set('Content-Type', 'application/json')
      .send({ name: 'a'.repeat(256) })
      .expect(422)
  })

  it('returns 422 when description exceeds 1000 characters', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request
      .post('/api/v1/lists')
      .send({ name: 'Reading', description: 'a'.repeat(1001) })
      .expect(422)
    expect(response.body.message).toBe('description must be 1000 characters or less')
  })

  it('counts an emoji as one character in the name and the description', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const input = { name: '🙂'.repeat(255), description: '🙂'.repeat(1000) }
    const response = await request.post('/api/v1/lists').send(input).expect(201)
    expect(response.body.list).toMatchObject(input)
    await request
      .post('/api/v1/lists')
      .send({ ...input, description: '🙂'.repeat(1001) })
      .expect(422)
  })

  it('returns 422 when body is JSON null', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request
      .post('/api/v1/lists')
      .set('Content-Type', 'application/json')
      .send('null')
      .expect(422)
  })

  it('returns 422 when name is not a string', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request
      .post('/api/v1/lists')
      .set('Content-Type', 'application/json')
      .send({ name: ['foo'] })
      .expect(422)
  })

  it('returns 422 when description is not a string or null', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request
      .post('/api/v1/lists')
      .set('Content-Type', 'application/json')
      .send({ name: 'test', description: 42 })
      .expect(422)
  })
})
