import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'

describe('public API misses', () => {
  const id = crypto.randomUUID()
  it.each([
    'unknown-resource',
    `topics/${id}`,
    ...[
      'card',
      'spending-category',
      'rewards-program',
      'rewards-program-status',
      'referral-program/validation-info',
      'retailer',
      'retailer/countries',
    ].map(route => `topics/${id}/${route}`),
    `referral-link-validations/${id}`,
    `users?username=miss${id.slice(0, 8)}`,
    `posts/${id}/images`,
    `posts/${id}/ancestors`,
    `posts/${id}/descendants`,
    `topics/${id}/experience-summary`,
    `topics/${id}/relation-previews`,
    'topics/compare?slugs=missing-one,missing-two',
    `fediverse/instances/${id}`,
    `hostnames/${id}`,
    `lists/${id}/items`,
    `communities/${id}`,
    `users/${id}`,
    `posts/${id}`,
    `stories/${id}`,
    `lists/${id}`,
    `rss-feeds/${id}`,
    `rss-feed-items/${id}`,
    `users/missinguser/landing-pages/${id}`,
  ])('shares a signed-out 404 for %s without replaying a request ID', async path => {
    const response = await createRequest()
      .get(`/api/v1/${path}`)
      .set('x-voucha-request-kind', 'cache-fill')
      .set('x-request-id', 'fill-only')
      .expect(404)
    expect(response.headers['cache-control']).toBe('public')
    expect(response.headers.vary).toContain('Authorization')
    expect(response.body).not.toHaveProperty('request_id')
  })

  it('keeps an authenticated missing post private', async () => {
    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    const response = await request.get(`/api/v1/posts/${id}`).expect(404)
    expect(response.headers['cache-control']).toBe('private, no-store')
  })

  it('retains the request ID on a direct missing topic response', async () => {
    const response = await createRequest()
      .get(`/api/v1/topics/${id}`)
      .set('x-request-id', 'direct')
      .expect(404)
    expect(response.headers['cache-control']).toBe('private, no-store')
    expect(response.body.request_id).toBe('direct')
  })
})
