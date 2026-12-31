import { createRequest } from '@voucha/test-helpers/api/server'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import { createTestUser, insertTestList, insertTestPost } from '@voucha/test-helpers'
import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { listFeedConfig } from '@services/lists/feed-config'

describe('GET /api/v1/lists/feed', () => {
  it('requires a viewer', async () => {
    await createRequest().get('/api/v1/lists/feed').expect(401)
  })

  it('links to comments under their root on REST and MCP', async () => {
    const [owner, viewer] = await Promise.all([createTestUser(), createTestUser()])
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: 'Replies',
      visibility: 'public',
    })
    const root = await insertTestPost({
      createdById: owner.id,
      title: 'Reading',
      slug: `reading-${owner.id}`,
      markdown: 'Books',
      postType: 'article',
    })
    const comment = await insertTestPost({
      createdById: owner.id,
      title: '',
      slug: `reply-${owner.id}`,
      markdown: 'My choice',
      postType: 'comment',
      rootId: root,
      parentId: root,
    })
    const writer = createRequest()
    const reader = createRequest()
    await Promise.all([writer.authenticateAs(owner), reader.authenticateAs(viewer)])
    await reader.put(`/api/v1/bookmarks/list/${list.id}/follow`).expect(200)
    await writer.post(`/api/v1/lists/${list.id}/items/posts`).send({ post_id: comment }).expect(201)
    const page = await reader.get('/api/v1/lists/feed').expect(200)
    const path = `/article/${root}/comment/${comment}`
    expect(Object.values(page.body.list_items)).toEqual([expect.objectContaining({ path })])
    const tool = await callStructuredMcpTool(
      { ...viewer, membership_plan: null },
      'read_my_lists',
      optionArgs('feed', {}),
      ['lists:read'],
    )
    expect(tool).toMatchObject({ results: [expect.objectContaining({ path })] })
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
    await add(first!.id, newer!)
    await add(first!.id, older!)
    await add(second!.id, older!)
    await reader.put(`/api/v1/bookmarks/post/${newer}/read`).expect(200)
    const page = await reader.get('/api/v1/lists/feed').query({ limit: 1 }).expect(200)
    expect(Object.values(page.body.list_items)).toEqual([
      expect.objectContaining({
        entity_id: older,
        is_read: false,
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
        is_read: true,
        list_name: 'First',
      }),
    ])
    expect(next.body.page_info.has_next_page).toBe(false)
    onTestFinished(overrideDynamicConfigFieldsForTest(listFeedConfig, { max_feed_candidates: 1 }))
    const gap = await reader
      .get('/api/v1/lists/feed')
      .query({ after: page.body.page_info.end_cursor })
      .expect(200)
    expect(gap.body.results).toEqual([])
    expect(gap.body.page_info.has_next_page).toBe(true)
    const fromTool = (after: string) =>
      callStructuredMcpTool(
        { ...viewer, membership_plan: null },
        'read_my_lists',
        optionArgs('feed', { after }),
        ['lists:read'],
      )
    expect(await fromTool(page.body.page_info.end_cursor)).toMatchObject({
      results: [],
      page_info: gap.body.page_info,
    })
    expect(await fromTool(gap.body.page_info.end_cursor)).toMatchObject({
      results: [expect.objectContaining({ entity_id: newer, list_name: 'First', is_read: true })],
    })
    const resumed = await reader
      .get('/api/v1/lists/feed')
      .query({ after: gap.body.page_info.end_cursor })
      .expect(200)
    expect(resumed.body.results).toEqual(next.body.results)
    expect(resumed.body.page_info.has_next_page).toBe(false)
  })
})
