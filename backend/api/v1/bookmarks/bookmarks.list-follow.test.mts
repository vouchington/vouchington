import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, createRandomString, insertTestList } from '@voucha/test-helpers'
import { write } from '@data-stores/psql'

describe('list follow bookmarks', () => {
  it('allows follow and unfollow of a public list', async () => {
    const owner = await createTestUser()
    const follower = await createTestUser()
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: `Follow list ${createRandomString(8)}`,
      visibility: 'public',
    })
    const request = createRequest()
    await request.authenticateAs(follower)

    await request.put(`/api/v1/bookmarks/list/${list.id}/follow`).expect(200)
    const active = await request.get(`/api/v1/bookmarks/list/${list.id}`).expect(200)
    expect(active.body.bookmarks.follow).toBe(true)
    await request.delete(`/api/v1/bookmarks/list/${list.id}/follow`).expect(204)
    const removed = await request.get(`/api/v1/bookmarks/list/${list.id}`).expect(200)
    expect(removed.body.bookmarks).toEqual({})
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

    await write('/* hideFollowedList */ UPDATE user_lists SET visibility = $2 WHERE id = $1', [
      list.id,
      'private',
    ])
    await request.get(`/api/v1/lists/${list.id}`).expect(404)
    const hidden = await request.get('/api/v1/lists/following').expect(200)
    expect(hidden.body.results).toEqual([])

    await write('/* restoreFollowedList */ UPDATE user_lists SET visibility = $2 WHERE id = $1', [
      list.id,
      'public',
    ])
    await request.get(`/api/v1/lists/${list.id}`).expect(200)
    const restored = await request.get('/api/v1/lists/following').expect(200)
    expect(restored.body.results).toEqual([{ __entity_type: 'list', id: list.id }])
  })
})
