import { createRequest } from '@voucha/test-helpers/api/server'
import { insertTestLocalFollow } from '@voucha/test-helpers/entities/follows'
import { saveTestListPost } from '@voucha/test-helpers/entities/lists'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import {
  createTestUser,
  insertTestList,
  insertTestPost,
  createTestTopic,
  createTestRssFeedWithTiming,
  createTestRssFeedItemWithUrl,
  disableTestRssFeed,
} from '@voucha/test-helpers'
import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { listFeedConfig } from '@services/lists/feed-config'
import { relationLimitsConfig } from '@services/entity-relations/relation-limits'

describe('GET /api/v1/lists/feed', () => {
  it('requires a viewer', async () => {
    await createRequest().get('/api/v1/lists/feed').expect(401)
  })

  it('omits a follower-only post from MCP while preserving the REST cursor for the next post', async () => {
    const [owner, viewer] = await Promise.all([createTestUser(), createTestUser()])
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: 'Reading',
      visibility: 'public',
    })
    const reader = createRequest()
    await reader.authenticateAs(viewer)
    await insertTestLocalFollow(viewer.id, owner.id)
    await reader.put(`/api/v1/bookmarks/list/${list.id}/follow`).expect(200)
    const publicId = await insertTestPost({
      createdById: owner.id,
      title: 'Everyone',
      slug: `everyone-${owner.id}`,
      markdown: 'Public',
    })
    const privateId = await insertTestPost({
      createdById: owner.id,
      title: 'Followers',
      slug: `followers-${owner.id}`,
      markdown: 'For followers',
      privacy: 'private',
      broadcast: 'followers',
    })
    await saveTestListPost(list.id, publicId)
    await saveTestListPost(list.id, privateId)
    const page = await reader.get('/api/v1/lists/feed').query({ limit: 1 }).expect(200)
    expect(page.body.posts[privateId]).toMatchObject({ markdown: 'For followers' })
    expect(page.body.page_info.has_next_page).toBe(true)
    const readFeed = (after?: string) =>
      callStructuredMcpTool(
        { ...viewer, membership_plan: null },
        'read_my_lists',
        optionArgs('feed', { limit: 1, after }),
        ['lists:read'],
      )
    const first = await readFeed()
    expect(first.results).toEqual([])
    expect(first.posts).toEqual({})
    expect(first.page_info).toEqual(page.body.page_info)
    expect(await readFeed(page.body.page_info.end_cursor)).toMatchObject({
      results: [{ entity_id: publicId }],
      posts: { [publicId]: { id: publicId } },
    })
  })

  it.each(['article', 'discussion'] as const)('hydrates news and %s replies', async rootType => {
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
      postType: rootType,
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
    const topic = await createTestTopic()
    const feed = await createTestRssFeedWithTiming(topic.id)
    const item = await createTestRssFeedItemWithUrl(feed, { markdown: 'A **good** read' })
    await writer
      .post(`/api/v1/lists/${list.id}/items/rss-feed-items`)
      .send({ rss_feed_item_id: item.id })
      .expect(201)
    const page = await reader.get('/api/v1/lists/feed').expect(200)
    const reply = {
      id: comment,
      root_post_id: root,
      root_post_type: rootType,
      post_type: 'comment',
    }
    expect(page.headers['cache-control']).toContain('no-store')
    expect(
      page.body.results.map(({ id }: { id: string }) => page.body.list_items[id]),
    ).toMatchObject([
      { entity_id: item.id, list_name: 'Replies' },
      { entity_id: comment, item_type: 'post' },
    ])
    expect(page.body.posts[comment]).toMatchObject({ ...reply, markdown: 'My choice' })
    expect(page.body.rss_feed_items[item.id]).toMatchObject({
      id: item.id,
      data: { title: item.title },
    })
    expect(page.body.rss_feed_item_content_html).toEqual({
      [item.id]: '<p>A <strong>good</strong> read</p>',
    })
    const detailPath = `/api/v1/lists/${list.id}/items`
    const detail = await reader.get(detailPath).expect(200)
    expect(detail.body.posts).toEqual(page.body.posts)
    expect(detail.body.rss_feed_items).toEqual(page.body.rss_feed_items)
    expect(detail.body.rss_feed_item_content_html).toEqual(page.body.rss_feed_item_content_html)
    expect(detail.body.list_items[detail.body.results[1].id]).toMatchObject({
      entity_id: comment,
    })
    const guest = await createRequest().get(detailPath).expect(200)
    expect(guest.body.posts[comment]).toMatchObject({ markdown: 'My choice' })
    expect(guest.body.rss_feed_items[item.id]).toMatchObject({ id: item.id })
    expect(guest.body).not.toHaveProperty('bookmarks')
    expect(guest.body).not.toHaveProperty('rss_feed_bookmarks')
    expect(guest.body).not.toHaveProperty('election_votes')
    expect(guest.body).not.toHaveProperty('bookmark_batch_limit')
    const readFeed = () =>
      callStructuredMcpTool(
        { ...viewer, membership_plan: null },
        'read_my_lists',
        optionArgs('feed', {}),
        ['lists:read'],
      )
    const tool = await readFeed()
    for (const row of [
      ...Object.values(page.body.list_items),
      ...Object.values(detail.body.list_items),
      ...(tool.results as unknown[]),
    ])
      expect(row).not.toHaveProperty('path')
    expect(tool).toMatchObject({
      results: [
        { entity_id: item.id, list_name: 'Replies' },
        { entity_id: comment, item_type: 'post' },
      ],
      posts: { [comment]: { ...reply, markdown: expect.stringContaining('My choice') } },
      rss_feed_items: { [item.id]: { id: item.id, title: expect.stringContaining(item.title) } },
    })
    await disableTestRssFeed(feed)
    const filtered = await reader.get(detailPath).expect(200)
    expect(filtered.body.rss_feed_items).toEqual({})
    expect(filtered.body.rss_feed_item_content_html).toEqual({})
    const restricted = await reader.get('/api/v1/lists/feed').expect(200)
    expect(restricted.body.rss_feed_items).toEqual({})
    expect(restricted.body.rss_feed_item_content_html).toEqual({})
    expect(Object.values(restricted.body.list_items)).toMatchObject([{ entity_id: comment }])
    expect(await readFeed()).toMatchObject({
      results: [{ entity_id: comment }],
      rss_feed_items: {},
    })
    await writer.patch(`/api/v1/lists/${list.id}`).send({ visibility: 'private' }).expect(200)
    const hidden = await reader.get('/api/v1/lists/feed').expect(200)
    expect(hidden.body.results).toEqual([])
    expect(hidden.body.list_items).toEqual({})
    expect(hidden.body.posts).toEqual({})
    const hiddenTool = await readFeed()
    expect(hiddenTool.results).toEqual([])
    expect(hiddenTool.posts).toEqual({})
  })

  it('attributes posts and RSS items to the newest followed list and skips older copies across pages', async () => {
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
    // Lowering admission must preserve both lists across pages and duplicate checks.
    await relationLimitsConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(relationLimitsConfig, { follow_list: 1 }))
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
    const topic = await createTestTopic()
    const feed = await createTestRssFeedWithTiming(topic.id)
    const item = await createTestRssFeedItemWithUrl(feed)
    const addNews = (listId: string) =>
      writer
        .post(`/api/v1/lists/${listId}/items/rss-feed-items`)
        .send({ rss_feed_item_id: item.id })
        .expect(201)
    await addNews(first!.id)
    await addNews(second!.id)
    const combined = await reader.get('/api/v1/lists/feed').expect(200)
    expect(Object.values(combined.body.list_items)).toEqual([
      expect.objectContaining({ entity_id: item.id, list_name: 'Second' }),
      expect.objectContaining({ entity_id: older, list_name: 'Second' }),
      expect.objectContaining({ entity_id: newer, list_name: 'First' }),
    ])
    onTestFinished(overrideDynamicConfigFieldsForTest(listFeedConfig, { max_feed_candidates: 1 }))
    const gap = await reader
      .get('/api/v1/lists/feed')
      .query({ after: page.body.page_info.end_cursor })
      .expect(200)
    expect(gap.body.results).toEqual([])
    expect(gap.body.posts).toEqual({})
    expect(gap.body.rss_feed_items).toEqual({})
    expect(gap.body.page_info.has_next_page).toBe(true)
    const fromTool = (after: string) =>
      callStructuredMcpTool(
        { ...viewer, membership_plan: null },
        'read_my_lists',
        optionArgs('feed', { after }),
        ['lists:read'],
      )
    const emptyToolPage = await fromTool(page.body.page_info.end_cursor)
    expect(emptyToolPage).toMatchObject({ results: [], page_info: gap.body.page_info })
    expect(emptyToolPage.posts).toEqual({})
    expect(emptyToolPage.rss_feed_items).toEqual({})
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
