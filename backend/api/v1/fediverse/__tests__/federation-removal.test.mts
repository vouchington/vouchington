import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'

// WebFinger's missing-resource test checks that route is mounted. Here we guard
// the removed federation paths and the two live NodeInfo endpoints.
describe('surfaces removed with the old federation server stay absent', () => {
  it.each([
    '/api/v1/activitypub/inbox',
    '/api/v1/activitypub/outbox',
    '/api/v1/mastodon/statuses', // Mastodon-compatible local REST API: never built, not part of Phase C
    '/ap/users/test/inbox', // the real inbox is the single shared POST /ap/inbox, never per-actor
    '/ap/users/test/outbox', // outbound delivery is push-based (Phase C4); no queryable outbox exists
  ])('does not mount %s', async path => {
    const request = createRequest()
    await request.get(path).expect(404)
  })
})

describe('Phase C ActivityPub discovery surfaces now serve', () => {
  it('mounts GET /.well-known/nodeinfo', async () => {
    const request = createRequest()
    const response = await request.get('/.well-known/nodeinfo').expect(200)
    expect(response.body.links).toBeDefined()
  })

  it('mounts GET /nodeinfo/2.0', async () => {
    const request = createRequest()
    const response = await request.get('/nodeinfo/2.0').expect(200)
    expect(response.body.protocols).toEqual(['activitypub'])
  })
})
