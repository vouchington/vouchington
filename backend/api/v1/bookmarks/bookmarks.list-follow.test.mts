import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import {
  createTestUser,
  createRandomString,
  insertTestList,
  setTestListVisibility,
} from '@voucha/test-helpers'

describe('list follow bookmarks', () => {
  it('follows an uppercase public list UUID and unfollows by its canonical UUID', async () => {
    const owner = await createTestUser()
    const follower = await createTestUser()
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: `Follow list ${createRandomString(8)}`,
      visibility: 'public',
    })
    const request = createRequest()
    await request.authenticateAs(follower)

    await request.put(`/api/v1/bookmarks/list/${list.id.toUpperCase()}/follow`).expect(200)
    const active = await request.get(`/api/v1/bookmarks/list/${list.id}`).expect(200)
    expect(active.body.bookmarks.follow).toBe(true)
    const afterReload = await request.get(`/api/v1/bookmarks/list/${list.id}`).expect(200)
    expect(afterReload.body.bookmarks.follow).toBe(true)
    await request.delete(`/api/v1/bookmarks/list/${list.id}/follow`).expect(204)
    const removed = await request.get(`/api/v1/bookmarks/list/${list.id}`).expect(200)
    expect(removed.body.bookmarks).toEqual({})
  })

  it('resolves an uppercase list UUID in an MCP follow batch', async () => {
    const [owner, follower] = await Promise.all([createTestUser(), createTestUser()])
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: `MCP follow ${createRandomString(8)}`,
      visibility: 'public',
    })
    const response = await callStructuredMcpTool(
      { ...follower, membership_plan: 'plus' },
      'manage_bookmark',
      optionArgs('set', {
        predicate: 'follow',
        targets: [{ entity_type: 'list', entity: list.id.toUpperCase() }],
      }),
      ['bookmarks:read', 'bookmarks:write', 'posts:write'],
    )
    expect(response.results).toMatchObject([{ status: 'set', bookmark: { object_id: list.id } }])
  })

  it('hides follows while a list is private and restores them when public again', async () => {
    const owner = await createTestUser()
    const follower = await createTestUser()
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: `Visibility list ${createRandomString(8)}`,
      visibility: 'public',
    })
    const request = createRequest()
    await request.authenticateAs(follower)
    await request.put(`/api/v1/bookmarks/list/${list.id}/follow`).expect(200)

    await setTestListVisibility(list.id, 'private')
    await request.get(`/api/v1/lists/${list.id}`).expect(404)
    const hidden = await request.get('/api/v1/lists/following').expect(200)
    expect(hidden.body.results).toEqual([])
    expect(hidden.body.unavailable_list_ids).toEqual([list.id])
    expect(hidden.body.lists).toEqual({})
    const tool = await callStructuredMcpTool(
      { ...follower, membership_plan: 'plus' },
      'read_my_lists',
      optionArgs('following', {}),
      ['lists:read'],
    )
    expect(tool).toMatchObject({ results: [], unavailable_list_ids: [list.id] })

    await setTestListVisibility(list.id, 'public')
    await request.get(`/api/v1/lists/${list.id}`).expect(200)
    const restored = await request.get('/api/v1/lists/following').expect(200)
    expect(restored.body.results).toEqual([{ __entity_type: 'list', id: list.id }])
    expect(restored.body.unavailable_list_ids).toEqual([])
  })

  it('allows an explicit unfollow while the followed list is private', async () => {
    const owner = await createTestUser()
    const follower = await createTestUser()
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: `Hidden unfollow ${createRandomString(8)}`,
      visibility: 'public',
    })
    const request = createRequest()
    await request.authenticateAs(follower)
    await request.put(`/api/v1/bookmarks/list/${list.id}/follow`).expect(200)

    await setTestListVisibility(list.id, 'private')
    const hidden = await request.get('/api/v1/lists/following').expect(200)
    expect(hidden.body.results).toEqual([])
    await request.delete(`/api/v1/bookmarks/list/${list.id}/follow`).expect(204)

    await setTestListVisibility(list.id, 'public')
    const restored = await request.get('/api/v1/lists/following').expect(200)
    expect(restored.body.results).toEqual([])
    const bookmarks = await request.get(`/api/v1/bookmarks/list/${list.id}`).expect(200)
    expect(bookmarks.body.bookmarks).toEqual({})
  })
})
