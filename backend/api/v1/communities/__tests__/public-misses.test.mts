import { beforeAll, describe, expect, it } from 'vitest'
import { createTestUser, insertTestCommunity } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'

describe('community cache fills', () => {
  let hiddenId: string
  let visibleId: string
  const signedIn = createRequest()
  beforeAll(async () => {
    const owner = await createTestUser()
    hiddenId = (await insertTestCommunity({ createdById: owner.id, visibility: 'private' })).id
    visibleId = (await insertTestCommunity({ createdById: owner.id })).id
    await signedIn.authenticateAs(await createTestUser())
  })

  it('keeps a news validation failure private after loading a public community', async () => {
    const response = await createRequest()
      .get(`/api/v1/communities/${visibleId}/news?feed_type=invalid`)
      .set('x-voucha-request-kind', 'cache-fill')
      .expect(422)
    expect(response.headers['cache-control']).toBe('private, no-store')
  })

  it.each([
    '',
    '/members',
    '/pinned-posts',
    '/news',
    '/posts',
    '/list-items/counts',
    '/list-items/domains',
    '/list-items/posts',
    '/list-items/rss-feeds',
    '/list-items/topics',
    '/list-items/urls',
  ])('shares indistinguishable anonymous misses on /communities/:id%s', async suffix => {
    const path = (id: string) => `/api/v1/communities/${id}${suffix}`
    const fill = (id: string) =>
      createRequest()
        .get(path(id))
        .set('x-voucha-request-kind', 'cache-fill')
        .set('x-request-id', crypto.randomUUID())

    const missingId = crypto.randomUUID()
    const missing = await fill(missingId).expect(404)
    const denied = await fill(hiddenId).expect(404)
    expect(missing.headers['cache-control']).toBe('public')
    expect(missing.headers.vary).toContain('Authorization')
    expect(missing.headers.vary).toContain('Cookie')
    expect(denied.headers).toEqual({
      ...missing.headers,
      date: expect.any(String),
      'server-timing': expect.any(String),
    })
    expect(denied.text).toBe(missing.text)
    expect(missing.body).toEqual({ message: 'Community not found' })

    const direct = await createRequest()
      .get(path(missingId))
      .set('x-request-id', 'direct')
      .expect(404)
    expect(direct.headers['cache-control']).not.toBe('public')
    expect(direct.body.request_id).toBe('direct')

    const inaccessible = await signedIn
      .get(path(hiddenId))
      .set('x-voucha-request-kind', 'cache-fill')
      .expect(suffix ? 404 : 200)
    expect(inaccessible.headers['cache-control']).not.toBe('public')

    const deviceCookie = signedIn.authCookie.split('; ').find(cookie => cookie.startsWith('dt='))
    const invalid = await fill(visibleId)
      .set('Cookie', deviceCookie ?? '')
      .expect(401)
    expect(invalid.headers['cache-control']).not.toBe('public')
    const success = await fill(visibleId).expect(200)
    expect(success.headers['cache-control']).toBe('public')
  })
})
