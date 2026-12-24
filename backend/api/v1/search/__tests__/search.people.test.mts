import { beforeAll, describe, expect, it } from 'vitest'
import type { PrivateUser } from '@services/users/types'
import {
  blockUser,
  createRandomString,
  createTestUser,
  insertTestTopic,
  muteUser,
  softDeleteUser,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'

describe('GET /api/v1/search people', () => {
  let viewer: PrivateUser

  beforeAll(async () => {
    viewer = await createTestUser()
  })

  const newPrefix = () => `ppl${createRandomString(8).toLowerCase()}`

  async function search(query: Record<string, string>, as: PrivateUser | null = viewer) {
    const request = createRequest()
    if (as) await request.authenticateAs(as)
    const { body } = await request.get('/api/v1/search').query(query).expect(200)
    return body
  }

  it('finds people by the start of a username, with or without the @ sign', async () => {
    const prefix = newPrefix()
    const user = await createTestUser({ username: `${prefix}ada` })
    const person = { id: user.id, username: `${prefix}ada` }

    expect((await search({ q: prefix })).people).toEqual([person])
    expect((await search({ q: `@${prefix.toUpperCase()}` })).people).toEqual([person])
  })

  it('finds nobody for a query with a null character', async () => {
    const prefix = newPrefix()
    await createTestUser({ username: `${prefix}ada` })
    expect((await search({ q: `${prefix}\0`, group: 'people' })).people).toEqual([])
  })

  it('leaves out people the viewer blocked or muted, but keeps them for others', async () => {
    const prefix = newPrefix()
    const [blocked, muted, visible] = await Promise.all(
      ['a', 'b', 'c'].map(suffix => createTestUser({ username: `${prefix}${suffix}` })),
    )
    await Promise.all([blockUser(viewer, blocked!), muteUser(viewer, muted!)])
    const ids = async (as: PrivateUser) =>
      (await search({ q: prefix }, as)).people.map((person: { id: string }) => person.id)

    expect(await ids(viewer)).toEqual([visible!.id])
    expect(await ids(visible!)).toEqual([blocked!.id, muted!.id, visible!.id])
  })

  it('leaves out suspended and deleted accounts', async () => {
    const prefix = newPrefix()
    const [suspended, deleted, visible] = await Promise.all(
      ['a', 'b', 'c'].map(suffix => createTestUser({ username: `${prefix}${suffix}` })),
    )
    await Promise.all([suspendUserForTest(suspended!.id), softDeleteUser(deleted!.id)])

    expect((await search({ q: prefix })).people).toEqual([
      { id: visible!.id, username: `${prefix}c` },
    ])
  })

  it('returns no people to a signed-out visitor', async () => {
    const prefix = newPrefix()
    await createTestUser({ username: `${prefix}ada` })

    expect((await search({ q: prefix }, null)).people).toEqual([])
  })

  it('searches only the requested group', async () => {
    const prefix = newPrefix()
    const [user] = await Promise.all([
      createTestUser({ username: prefix }),
      insertTestTopic({ name: prefix, slug: prefix, createdById: viewer.id }),
    ])

    expect((await search({ q: prefix })).topics).toHaveLength(1)
    expect(await search({ q: prefix, group: 'people' })).toEqual({
      topics: [],
      posts: [],
      posts_page_info: { start_cursor: null, end_cursor: null, has_next_page: false },
      news: [],
      domains: [],
      communities: [],
      people: [{ id: user.id, username: prefix }],
      sources: [],
      lists: [],
    })
  })

  it('rejects an unknown group', async () => {
    await createRequest().get('/api/v1/search').query({ q: 'ada', group: 'secrets' }).expect(422)
  })
})
