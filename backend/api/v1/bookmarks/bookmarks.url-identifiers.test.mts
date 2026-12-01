import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { upsertTestHostnameId } from '@voucha/test-helpers/entities/email-domain-hostname'
import { insertTestUrl } from '@voucha/test-helpers/entities/urls'
import { enableQueryCapture, stopTestQueryCapture } from '@voucha/test-helpers/query-capture'
import type { PrivateUser } from '@services/users/types'

/**
 * Reference lookups a route request ran, filtered to statements that carry the given value, which
 * no other test in the shared fork shares. A request runs outside the test's async scope, so this
 * uses the global capture.
 */
async function referenceLookupsFor(run: () => Promise<unknown>, value: string) {
  enableQueryCapture()
  try {
    await run()
    return stopTestQueryCapture().filter(
      query =>
        /get(CanonicalUrls|UrlHostnames)ByAnyBatch/.test(query.text) &&
        JSON.stringify(query.values).includes(value),
    )
  } finally {
    stopTestQueryCapture()
  }
}

describe('bookmark routes - url and hostname identifiers', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  async function authenticatedRequest() {
    const request = createRequest()
    await request.authenticateAs(user)
    return request
  }

  it('saves a URL named by its URL and reads it back by id', async () => {
    const hostname = `bookmark-url-${crypto.randomUUID().slice(0, 8)}.example.test`
    const hostnameId = await upsertTestHostnameId(hostname)
    const url = `https://${hostname}/page`
    const id = await insertTestUrl({ url, hostnameId })
    const request = await authenticatedRequest()

    const lookups = await referenceLookupsFor(async () => {
      await request.put(`/api/v1/bookmarks/url/${encodeURIComponent(url)}/save`).expect(200)
    }, hostname)
    const byId = await request.get(`/api/v1/bookmarks/url/${id}`).expect(200)

    // One URL statement and one hostname visibility statement.
    expect(lookups).toHaveLength(2)
    expect(byId.body.bookmarks.save).toBe(true)
  })

  it('mutes a hostname by name with one lookup, and by id with none', async () => {
    const hostname = `bookmark-host-${crypto.randomUUID().slice(0, 8)}.example.test`
    const hostnameId = await upsertTestHostnameId(hostname)
    const request = await authenticatedRequest()

    const byName = await referenceLookupsFor(async () => {
      await request.put(`/api/v1/bookmarks/url_hostname/${hostname}/mute`).expect(200)
    }, hostname)
    const byId = await referenceLookupsFor(async () => {
      await request.get(`/api/v1/bookmarks/url_hostname/${hostnameId}`).expect(200)
    }, hostnameId)

    expect(byName).toHaveLength(1)
    expect(byId).toHaveLength(0)
  })

  it('answers 404 for an unknown URL or hostname and 422 for a malformed one', async () => {
    const request = await authenticatedRequest()
    const missingHost = `missing-${crypto.randomUUID().slice(0, 8)}.example.test`

    await request.put(`/api/v1/bookmarks/url_hostname/${missingHost}/mute`).expect(404)
    await request
      .put(`/api/v1/bookmarks/url/${encodeURIComponent(`https://${missingHost}/x`)}/save`)
      .expect(404)
    await request.put('/api/v1/bookmarks/url_hostname/not%20a%20hostname/mute').expect(422)
    await request.put('/api/v1/bookmarks/url/not%20a%20url/save').expect(422)
  })

  it('answers 404 for the name of a private hostname, as for an unknown one', async () => {
    const hostname = `bookmark-private-${crypto.randomUUID().slice(0, 8)}.example.test`
    const hostnameId = await upsertTestHostnameId(hostname, {}, 'private_email')
    const request = await authenticatedRequest()

    await request.get(`/api/v1/bookmarks/url_hostname/${hostname}`).expect(404)
    await request.get(`/api/v1/bookmarks/url_hostname/${hostnameId}`).expect(200)
  })

  it('answers 404 for the text of a URL on a hidden hostname, and 200 for its id', async () => {
    const hostname = `bookmark-hidden-${crypto.randomUUID().slice(0, 8)}.example.test`
    const hostnameId = await upsertTestHostnameId(hostname, {}, 'private_email')
    const url = `https://${hostname}/page`
    const id = await insertTestUrl({ url, hostnameId })
    const request = await authenticatedRequest()

    await request.get(`/api/v1/bookmarks/url/${encodeURIComponent(url)}`).expect(404)
    await request.get(`/api/v1/bookmarks/url/${id}`).expect(200)
  })
})
