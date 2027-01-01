import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { webSearchConfig } from '@services/web-search/config'
import { setUrlHostnameVotes } from '@voucha/test-helpers/entities/url-hostnames/votes'
import { updateUrlHostnameBlocked } from '@voucha/test-helpers/entities/url-hostnames/mutations'
import { randomUUID } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestPost,
  createTestUser,
  insertEntityRelation,
  updateTestEntityRelationCreatedAt,
  blockUser,
  suspendTestUser,
} from '@voucha/test-helpers'
import {
  VOUCH,
  createLink,
  search,
  following,
  createPair,
  endorsementsOf,
} from '@voucha/test-helpers/api/web-search-links'
describe('link orders and random picks', () => {
  it.each(['web&sort=recent', 'community&sort=trusted', 'following&sort=relevance'])(
    'rejects %s',
    async params => {
      await createRequest().get(`/api/v1/web-search?scope=${params}`).expect(422)
    },
  )
  it('counts people once across addresses, excludes stale vouches and isolates anonymous pages by order', async () => {
    const host = `sort-${randomUUID()}.com`
    const { viewer, friend } = await createPair()
    const popular = await createLink(host)
    const newer = await createLink(`new.${host}`)
    const alias = await createLink(undefined, newer.urlId)
    const stale = await createTestUser()
    await insertEntityRelation(VOUCH, friend.id, popular.urlId)
    await insertEntityRelation(VOUCH, viewer.id, popular.urlId)
    await insertEntityRelation(VOUCH, friend.id, newer.urlId)
    await insertEntityRelation(VOUCH, friend.id, alias.urlId)
    await insertEntityRelation(VOUCH, stale.id, newer.urlId)
    await updateTestEntityRelationCreatedAt(
      VOUCH,
      stale.id,
      newer.urlId,
      new Date(Date.now() - 31 * 86400000),
    )
    const params = { scope: 'community', query: `site:${host}`, limit: '1' }
    const recent = await search(null, params)
    expect(recent.results[0]?.url.id).toBe(newer.urlId)
    const sorted = { ...params, sort: 'most_vouched' }
    const first = await search(null, sorted)
    expect(first.results[0]?.url.id).toBe(popular.urlId)
    expect(endorsementsOf(first.results, popular.urlId)).toEqual([['vouched', []]])
    const after = first.page_info.end_cursor!
    const second = await search(null, { ...sorted, after })
    expect(second.results[0]).toMatchObject({ url: { id: newer.urlId }, vouches: { count: 2 } })
    await createRequest()
      .get(`/api/v1/web-search?${new URLSearchParams({ ...params, after }).toString()}`)
      .expect(400)
    expect((await following(viewer, { sort: 'most_vouched' })).map(r => r.url.id)).toEqual([
      newer.urlId,
      popular.urlId,
    ])
  })
  it('breaks following ties by id and puts post-only links after vouches', async () => {
    const { viewer, friend } = await createPair()
    const first = await createLink()
    const second = await createLink()
    const posted = await createLink()
    const at = new Date(Date.now() - 86400000)
    await insertEntityRelation(VOUCH, friend.id, first.urlId)
    await insertEntityRelation(VOUCH, friend.id, second.urlId)
    await updateTestEntityRelationCreatedAt(VOUCH, friend.id, first.urlId, at)
    await updateTestEntityRelationCreatedAt(VOUCH, friend.id, second.urlId, at)
    await createTestPost({ user: friend, post_type: 'link', url_id: posted.urlId })
    const params = { scope: 'following', sort: 'most_vouched', limit: '1' }
    const page = await search(viewer, params)
    expect(page.results[0]?.url.id).toBe(second.urlId)
    const next = await search(viewer, { ...params, after: page.page_info.end_cursor! })
    expect(next.results[0]?.url.id).toBe(first.urlId)
    const last = await search(viewer, { ...params, after: next.page_info.end_cursor! })
    expect(last.results.map(r => r.url.id)).toEqual([posted.urlId])
  })
  it('prioritizes alternatives before applying the random cap', async () => {
    const { viewer, friend } = await createPair()
    const older = await createLink()
    const latest = await createLink()
    await insertEntityRelation(VOUCH, friend.id, older.urlId)
    await insertEntityRelation(VOUCH, friend.id, latest.urlId)
    await webSearchConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(webSearchConfig, { random_cap: 1 })
    try {
      const agent = createRequest()
      await agent.authenticateAs(viewer)
      const path = '/api/v1/web-search/random?scope=following'
      expect((await agent.get(path).expect(200)).body.result.url.id).toBe(latest.urlId)
      expect(
        (await agent.get(`${path}&previous=${latest.urlId}`).expect(200)).body.result.url.id,
      ).toBe(older.urlId)
    } finally {
      restore()
    }
  })
  it('excludes both directions of blocking in the default Community order', async () => {
    const host = `blocks-${randomUUID()}.com`
    const viewer = await createTestUser()
    const blocked = await createTestUser()
    const blocker = await createTestUser()
    const visible = await createLink(host)
    const hidden = await createLink(`out.${host}`)
    const other = await createLink(`in.${host}`)
    await insertEntityRelation(VOUCH, viewer.id, visible.urlId)
    await insertEntityRelation(VOUCH, blocked.id, hidden.urlId)
    await insertEntityRelation(VOUCH, blocker.id, other.urlId)
    await blockUser(viewer, blocked)
    await blockUser(blocker, viewer)
    const page = await search(viewer, { scope: 'community', query: `site:${host}` })
    expect(page.results.map(r => r.url.id)).toEqual([visible.urlId])
  })

  it('keeps the two capped address sets fixed across trusted pages', async () => {
    const host = `cap-${randomUUID()}.com`
    const user = await createTestUser()
    const older = await createLink(host)
    const alias = await createLink(undefined, older.urlId)
    const stale = await createLink(`stale.${host}`)
    const newest = await createLink(`new.${host}`)
    await insertEntityRelation(VOUCH, user.id, stale.urlId)
    await insertEntityRelation(VOUCH, user.id, alias.urlId)
    await webSearchConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(webSearchConfig, { chunk_cap: 1 })
    try {
      const params = { query: `site:${host}`, sort: 'trusted', limit: '1' }
      const first = await search(user, params)
      expect(first.results.map(r => r.url.id)).toEqual([older.urlId])
      const second = await search(user, { ...params, after: first.page_info.end_cursor! })
      expect(second.results.map(r => r.url.id)).toEqual([newest.urlId])
      expect(second.page_info.has_next_page).toBe(false)
    } finally {
      restore()
    }
  })
  it('ranks only matches by trust and pages through ties in the anonymous cache', async () => {
    const host = `trust-${randomUUID()}.com`
    const a = await createLink(host)
    const b = await createLink(`b.${host}`)
    const c = await createLink(`c.${host}`)
    const other = await createLink()
    const voucher = await createTestUser()
    await insertEntityRelation(VOUCH, voucher.id, a.urlId)
    await insertEntityRelation(VOUCH, voucher.id, other.urlId)
    const params = { query: host, limit: '1' }
    expect((await search(null, params)).results[0]?.url.id).toBe(c.urlId)
    const sorted = { ...params, sort: 'trusted' }
    const first = await search(null, sorted)
    expect(first.results[0]?.url.id).toBe(a.urlId)
    const after = first.page_info.end_cursor!
    await createRequest()
      .get(`/api/v1/web-search?${new URLSearchParams({ ...params, after }).toString()}`)
      .expect(400)
    const second = await search(null, { ...sorted, after })
    expect(second.results[0]?.url.id).toBe(c.urlId)
    const last = await search(null, { ...sorted, after: second.page_info.end_cursor! })
    expect(last.results.map(r => r.url.id)).toEqual([b.urlId])
    expect(last.page_info.has_next_page).toBe(false)
  })
  it('combines fractional site scores with page trust before taking the first page', async () => {
    const host = `votes-${randomUUID()}.com`
    const high = await createLink(host)
    const page = await createLink(`page.${host}`)
    const low = await createLink(`low.${host}`)
    const user = await createTestUser()
    await insertEntityRelation(VOUCH, user.id, page.urlId)
    await setUrlHostnameVotes(high.hostnameId, 3, 0, { up: 2.5, down: 0 })
    await setUrlHostnameVotes(low.hostnameId, 2, 1)
    const params = { query: `site:${host}`, sort: 'trusted', limit: '1' }
    const first = await search(null, params)
    expect(first.results[0]?.url.id).toBe(high.urlId)
    const second = await search(null, { ...params, after: first.page_info.end_cursor! })
    expect(second.results[0]?.url.id).toBe(page.urlId)
  })
  it('samples only eligible vouches in the selected scope and skips the previous page', async () => {
    const { viewer, friend } = await createPair()
    const stranger = await createTestUser()
    const host = `pick-${randomUUID()}.com`
    const a = await createLink(host)
    const b = await createLink(`b.${host}`)
    const alias = await createLink(undefined, a.urlId)
    await insertEntityRelation(VOUCH, friend.id, a.urlId)
    await insertEntityRelation(VOUCH, stranger.id, b.urlId)
    const blocked = await createLink(`blocked.${host}`)
    await insertEntityRelation(VOUCH, friend.id, blocked.urlId)
    await updateUrlHostnameBlocked(blocked.hostnameId, true)
    const path = `/api/v1/web-search/random?query=site:${host}`
    const anon = await createRequest().get(`${path}&previous=${a.urlId}`).expect(200)
    expect(anon.headers['cache-control']).toContain('no-store')
    expect(anon.body.result).toMatchObject({
      url: { id: b.urlId },
      endorsements: [{ signal: 'vouched', users: [] }],
    })
    const request = createRequest()
    await request.authenticateAs(viewer)
    const picked = await request.get(`${path}&scope=following`).expect(200)
    expect(picked.body.result).toMatchObject({
      url: { id: a.urlId },
      endorsements: [{ users: [{ id: friend.id }] }],
    })
    await insertEntityRelation(VOUCH, viewer.id, alias.urlId)
    expect((await request.get(`${path}&scope=following`).expect(200)).body.result).toBeNull()
    await blockUser(stranger, viewer)
    expect((await request.get(path).expect(200)).body.result).toBeNull()
    await suspendTestUser(stranger.id)
    expect((await createRequest().get(path).expect(200)).body.result.url.id).toBe(a.urlId)
    expect((await createRequest().get(`${path}%20missingword`).expect(200)).body.result).toBeNull()
  })
})
