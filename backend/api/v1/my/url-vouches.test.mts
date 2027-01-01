import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createTestUserDirect,
  insertEntityRelation,
  insertTestUrl,
  insertTestUrlHostname,
  suspendTestUser,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { getUrlVouchSummaries } from '@services/web-search'

async function signIn(user: PrivateUser) {
  const request = createRequest()
  await request.authenticateAs(user)
  return request
}

async function createLink(isBlocked = false, canonicalUrlId?: string) {
  const hostname = `vouch-${randomUUID()}.com`
  const hostnameId = await insertTestUrlHostname({ hostname, is_blocked: isBlocked })
  const url = `https://${hostname}/page`
  return { url, hostname, urlId: await insertTestUrl({ url, hostnameId, canonicalUrlId }) }
}

describe('POST /api/v1/my/url-vouches', () => {
  it('adds a new link, vouches once, and lets the member remove the vouch', async () => {
    const request = await signIn(await createTestUser())
    const address = `new-${randomUUID()}.com/page`

    const created = await request.post('/api/v1/my/url-vouches').send({ url: address }).expect(201)
    const { url_id: urlId } = created.body
    expect(created.body.vouches).toEqual({ count: 1, viewer_vouch_url_id: urlId })
    const again = await request
      .post('/api/v1/my/url-vouches')
      .send({ url: `https://${address}` })
      .expect(201)
    expect(again.body).toEqual(created.body)

    await request.delete(`/api/v1/bookmarks/url/${urlId}/vouch`).expect(204)
    const { body } = await request.get(`/api/v1/bookmarks/url/${urlId}`).expect(200)
    expect(body.bookmarks.vouch).toBeFalsy()
  })

  it('removes the vouches on every address of the page, and only the caller’s', async () => {
    const [user, other, page] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createLink(),
    ])
    const variant = await createLink(false, page.urlId)
    for (const { urlId } of [page, variant])
      await insertEntityRelation('relation__user__vouch__url', user.id, urlId)
    await insertEntityRelation('relation__user__vouch__url', other.id, page.urlId)
    const request = await signIn(user)

    await request.delete(`/api/v1/bookmarks/url/${variant.urlId}/vouch`).expect(204)

    const summaries = await getUrlVouchSummaries(user.id, [page.urlId])
    expect(summaries.get(page.urlId)).toEqual({ count: 1, viewer_vouch_url_id: null })
  })

  it.each(['not a link', 'ftp://example.com/file', 'http://localhost/x'])(
    'refuses %s',
    async url => {
      const request = await signIn(await createTestUser())
      await request.post('/api/v1/my/url-vouches').send({ url }).expect(422)
    },
  )

  it('refuses a blocked site', async () => {
    const [request, link] = await Promise.all([createTestUser().then(signIn), createLink(true)])
    await request.post('/api/v1/my/url-vouches').send({ url: link.url }).expect(400)
  })

  it('refuses signed-out and suspended callers', async () => {
    const [user, link] = await Promise.all([createTestUser(), createLink()])
    await createRequest().post('/api/v1/my/url-vouches').send({ url: link.url }).expect(401)
    await suspendTestUser(user.id)
    const request = await signIn(user)
    await request.post('/api/v1/my/url-vouches').send({ url: link.url }).expect(403)
  })

  it('needs a verified email on both vouch routes, but never to remove a vouch', async () => {
    const [user, link] = await Promise.all([createTestUserDirect(), createLink()])
    const request = await signIn(user)
    const path = `/api/v1/bookmarks/url/${link.urlId}/vouch`

    const created = await request.post('/api/v1/my/url-vouches').send({ url: link.url }).expect(403)
    expect(JSON.stringify(created.body)).toContain('EMAIL_VERIFICATION_REQUIRED')
    await request.put(path).expect(403)

    await insertEntityRelation('relation__user__vouch__url', user.id, link.urlId)
    await request.delete(path).expect(204)
  })

  it('charges the daily vote quota on both routes', async () => {
    const request = await signIn(await createTestUser())
    const link = await createLink()
    await request.post('/api/v1/my/url-vouches').send({ url: link.url }).expect(201)
    for (let used = 1; used < 10; used++)
      await request.put(`/api/v1/bookmarks/url/${link.urlId}/vouch`).expect(200)
    await request.put(`/api/v1/bookmarks/url/${link.urlId}/vouch`).expect(429)
    await request.post('/api/v1/my/url-vouches').send({ url: link.url }).expect(429)
  })
})
