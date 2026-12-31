import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertTestList, insertTestPost } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'

describe('GET /api/v1/lists/feed', () => {
  it('requires a viewer', async () => {
    await createRequest().get('/api/v1/lists/feed').expect(401)
  })

  it('attributes the most recent addition and skips older copies across pages', async () => {
    const [owner, viewer] = await Promise.all([createTestUser(), createTestUser()])
    const [first, second] = await Promise.all(
      ['First', 'Second'].map(name =>
        insertTestList({ ownerUserId: owner.id, name, visibility: 'public' }),
      ),
    )
    const [older, newer] = await Promise.all(
      ['Earlier', 'Later'].map(title =>
        insertTestPost({
          createdById: owner.id,
          title,
          slug: `${title.toLowerCase()}-${owner.id}`,
          markdown: title,
        }),
      ),
    )
    const writer = createRequest()
    const reader = createRequest()
    await Promise.all([writer.authenticateAs(owner), reader.authenticateAs(viewer)])
    await Promise.all(
      [first!, second!].map(list =>
        reader.put(`/api/v1/bookmarks/list/${list.id}/follow`).expect(200),
      ),
    )
    const add = (listId: string, id: string) =>
      writer.post(`/api/v1/lists/${listId}/items/posts`).send({ post_id: id }).expect(201)
    await add(first!.id, older!)
    await add(first!.id, newer!)
    await add(second!.id, older!)
    const page = await reader.get('/api/v1/lists/feed').query({ limit: 1 }).expect(200)
    expect(Object.values(page.body.list_items)).toEqual([
      expect.objectContaining({
        entity_id: older,
        list_name: 'Second',
      }),
    ])
    const next = await reader
      .get('/api/v1/lists/feed')
      .query({ after: page.body.page_info.end_cursor })
      .expect(200)
    expect(Object.values(next.body.list_items)).toEqual([
      expect.objectContaining({
        entity_id: newer,
        list_name: 'First',
      }),
    ])
    expect(next.body.page_info.has_next_page).toBe(false)
  })
})
