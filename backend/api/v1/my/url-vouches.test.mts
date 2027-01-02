import { editUrlVouchNote } from '@services/entity-relations/url-vouch-note'
import { getFollowerDistributionNoteMax } from '@services/user-product-limits'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createTestUserDirect,
  insertEntityRelation,
  insertTestCrawl,
  insertTestUrl,
  insertTestUrlHostname,
  suspendTestUser,
} from '@voucha/test-helpers'
import { addDomainsToBloomFilter } from '@services/urls-domains-blacklist/bloom-filter'
import type { PrivateUser } from '@services/users/types'
import { getUrlVouchSummaries } from '@services/web-search'
import { webSearchConfig } from '@services/web-search/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'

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

describe('GET /api/v1/my/url-vouches', () => {
  const path = '/api/v1/my/url-vouches'

  it('keeps the list private and pages canonical links in either order', async () => {
    const user = await createTestUser()
    const request = await signIn(user)
    const first = await createLink()
    const variant = await createLink(false, first.urlId)
    const last = await createLink()
    await insertTestCrawl({
      urlId: first.urlId,
      statusCode: 200,
      markdown: '',
      title: 'Quiet woods',
      metaTags: { description: 'Trees' },
    })
    for (const link of [first, variant, last]) {
      await insertEntityRelation('relation__user__vouch__url', user.id, link.urlId)
    }
    await createRequest().get(path).expect(401)
    const other = await signIn(await createTestUser())
    expect((await other.get(path).expect(200)).body.results).toEqual([])
    const newest = (await request.get(path).query({ limit: 1 }).expect(200)).body
    expect(newest.results).toMatchObject([{ id: last.urlId, description: null }])
    const next = await request
      .get(path)
      .query({ limit: 1, after: newest.page_info.end_cursor })
      .expect(200)
    expect(next.body.results).toMatchObject([{ id: first.urlId, description: 'Trees' }])
    expect(next.body.page_info.has_next_page).toBe(false)
    const oldest = await request.get(path).query({ sort: 'oldest' }).expect(200)
    expect(oldest.body.results).toMatchObject([{ id: first.urlId }, { id: last.urlId }])
    for (const query of ['quiet', first.hostname, `site:${first.hostname}`]) {
      const filtered = await request.get(path).query({ query }).expect(200)
      expect(filtered.body.results).toMatchObject([{ id: first.urlId }])
    }
  })
})

describe('POST /api/v1/my/url-vouches', () => {
  it('adds a new link, vouches once, and lets the member remove the vouch', async () => {
    const request = await signIn(await createTestUser())
    const address = `new-${randomUUID()}.com/page`

    const created = await request.post('/api/v1/my/url-vouches').send({ url: address }).expect(201)
    const { url_id: urlId } = created.body
    expect(created.body.vouches).toEqual({
      count: 1,
      count_capped: false,
      viewer_vouch_url_id: urlId,
    })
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
    expect(summaries.get(page.urlId)).toEqual({
      count: 1,
      count_capped: false,
      viewer_vouch_url_id: null,
    })
  })

  it('stops counting at the cap, and still finds the viewer’s vouch on another address', async () => {
    const [viewer, page] = await Promise.all([createTestUser(), createLink()])
    const variant = await createLink(false, page.urlId)
    const others = await Promise.all([createTestUser(), createTestUser()])
    for (const { id } of others)
      await insertEntityRelation('relation__user__vouch__url', id, page.urlId)
    await insertEntityRelation('relation__user__vouch__url', viewer.id, variant.urlId)
    await webSearchConfig.waitForInitialization()
    const summaryAt = async (vouch_count_cap: number) => {
      const restore = overrideDynamicConfigFieldsForTest(webSearchConfig, { vouch_count_cap })
      try {
        return (await getUrlVouchSummaries(viewer.id, [page.urlId])).get(page.urlId)
      } finally {
        restore()
      }
    }

    expect(await summaryAt(1)).toEqual({
      count: 1,
      count_capped: true,
      viewer_vouch_url_id: variant.urlId,
    })
    expect(await summaryAt(3)).toEqual({
      count: 3,
      count_capped: false,
      viewer_vouch_url_id: variant.urlId,
    })
  })

  it('reads a port after the host as part of the address', async () => {
    const request = await signIn(await createTestUser())
    const url = `new-${randomUUID()}.com:8080/page`
    await request.post('/api/v1/my/url-vouches').send({ url }).expect(201)
  })

  it.each([
    'not a link',
    'ftp://example.com/file',
    'http://localhost/x',
    'mailto:tests+linkvouch@voucha.ai',
    'tests+linkvouch@voucha.ai',
    'https://tests+linkvouch@voucha.ai/page',
  ])('refuses %s', async url => {
    const request = await signIn(await createTestUser())
    await request.post('/api/v1/my/url-vouches').send({ url }).expect(422)
  })

  it('refuses a blocked site', async () => {
    const [request, link] = await Promise.all([createTestUser().then(signIn), createLink(true)])
    await request.post('/api/v1/my/url-vouches').send({ url: link.url }).expect(400)
  })

  it('accepts a site that the blocklist filter matches but the blocklist does not hold', async () => {
    const [request, link] = await Promise.all([createTestUser().then(signIn), createLink()])
    await addDomainsToBloomFilter([link.hostname])
    await request.post('/api/v1/my/url-vouches').send({ url: link.url }).expect(201)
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
    const user = await createTestUser()
    const request = await signIn(user)
    const link = await createLink()
    await request.post('/api/v1/my/url-vouches').send({ url: link.url }).expect(201)
    const edit = `/api/v1/my/url-vouches/${link.urlId}/note`
    const tooLong = 'a'.repeat(getFollowerDistributionNoteMax() + 1)
    expect((await request.patch(edit).send({ note: tooLong }).expect(400)).body.code).toBe(
      'NOTE_TOO_LONG',
    )
    await request.patch(edit).send({ note: ' ' }).expect(400)
    for (let used = 1; used < 10; used++)
      await request.put(`/api/v1/bookmarks/url/${link.urlId}/vouch`).expect(200)
    await request.put(`/api/v1/bookmarks/url/${link.urlId}/vouch`).expect(429)
    await request.post('/api/v1/my/url-vouches').send({ url: link.url }).expect(429)
    await editUrlVouchNote(user.id, link.urlId, 'Keep until cleared')
    await request.patch(edit).send({ note: 'Updated' }).expect(429)
    await request.patch(edit).send({ note: null }).expect(204)
    expect(
      (await request.get('/api/v1/my/url-vouches').expect(200)).body.results[0].note,
    ).toBeNull()
  })
})
