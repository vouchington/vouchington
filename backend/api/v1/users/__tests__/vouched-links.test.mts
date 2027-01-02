import { createLink, VOUCH } from '@voucha/test-helpers/api/web-search-links'
import { randomUUID } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  insertTestUrlHostname,
  insertTestUrl,
  createTestUser,
  createTestUrlWithHostname,
  insertEntityRelation,
  followUser,
  blockUser,
} from '@voucha/test-helpers'

describe('Vouched links', () => {
  it.each([
    ['everyone', 200, 200, 200],
    ['users', 404, 200, 200],
    ['followers', 404, 200, 404],
    ['mutual_followers', 404, 404, 404],
    ['nobody', 404, 404, 404],
  ] as const)('applies %s to vouched links', async (audience, anon, following, other) => {
    const [owner, follower, stranger] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const path = `/api/v1/users/${owner.id}/vouched-links`
    const mine = createRequest()
    const friend = createRequest()
    const visitor = createRequest()
    await Promise.all([
      mine.authenticateAs(owner),
      friend.authenticateAs(follower),
      visitor.authenticateAs(stranger),
    ])
    await followUser(follower, owner)
    await mine.patch(`/api/v1/users/${owner.id}`).send({ likes_visibility: audience }).expect(200)
    const empty = await mine.get(path).expect(200)
    expect(empty.body.results).toEqual([])
    expect(empty.headers['cache-control']).toContain('no-store')
    const id = await createTestUrlWithHostname()
    await insertEntityRelation('relation__user__vouch__url', owner.id, id)
    expect((await mine.get(path).expect(200)).body.results).toMatchObject([
      { id, vouches: { viewer_vouch_url_id: id } },
    ])
    await createRequest().get(path).expect(anon)
    await friend.get(path).expect(following)
    await visitor.get(path).expect(other)
    if (audience === 'mutual_followers') {
      await followUser(owner, follower)
      await friend.get(path).expect(200)
    }
    if (audience === 'everyone') {
      await blockUser(follower, owner)
      await blockUser(owner, stranger)
      await friend.get(path).expect(404)
      await visitor.get(path).expect(404)
    }
  })
  it('pages past blocked sites, deduplicates aliases and reflects changes immediately', async () => {
    const owner = await createTestUser()
    const mine = createRequest()
    await mine.authenticateAs(owner)
    const path = `/api/v1/users/${owner.id}/vouched-links`
    const first = await createLink()
    const alias = await createLink(undefined, first.urlId)
    const last = await createLink()
    const hostname = `blocked-${randomUUID()}.com`
    const hostnameId = await insertTestUrlHostname({ hostname, is_blocked: true })
    const blocked = await insertTestUrl({ url: `https://${hostname}/`, hostnameId })
    for (const id of [first.urlId, alias.urlId, blocked, last.urlId])
      await insertEntityRelation(VOUCH, owner.id, id)
    const reader = createRequest()
    const newest = (await reader.get(path).query({ limit: 1 }).expect(200)).body
    expect(newest.results).toMatchObject([{ id: last.urlId }])
    expect(newest.page_info.has_next_page).toBe(true)
    const next = (
      await reader.get(path).query({ limit: 1, after: newest.page_info.end_cursor }).expect(200)
    ).body
    expect(next.results).toMatchObject([{ id: first.urlId }])
    expect(next.page_info.has_next_page).toBe(false)
    await mine.delete(`/api/v1/bookmarks/url/${alias.urlId}/vouch`).expect(204)
    expect((await reader.get(path).expect(200)).body.results).toMatchObject([{ id: last.urlId }])
    await mine.patch(`/api/v1/users/${owner.id}`).send({ likes_visibility: 'nobody' }).expect(200)
    await reader.get(path).expect(404)
  })
})
