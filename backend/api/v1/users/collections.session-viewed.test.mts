import { describe, expect, it } from 'vitest'
import { v7 } from 'uuid'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestTopic,
  createTestRssFeedWithTiming,
  createTestRssFeedItemWithUrl,
} from '@voucha/test-helpers'
import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { upsertRecentlyViewed } from '@services/recently-viewed'

async function sessionRequest(sid: string) {
  const { deviceToken, sessionToken } = await createDeviceAndSessionTokens({ did: v7(), sid })
  const request = createRequest()
  request.set('Cookie', `dt=${deviceToken.token}; st=${sessionToken.token}`)
  return request
}

describe('session viewed collections', () => {
  it('paginates only this session and refuses another session’s cursor', async () => {
    const sid = v7()
    const request = await sessionRequest(sid)
    const other = await sessionRequest(v7())
    const topics = await Promise.all([createTestTopic(), createTestTopic()])
    const ids = topics.map(topic => topic.id)
    await upsertRecentlyViewed('topic', ids, sid, null)
    const path = '/api/v1/users/me/topics/viewed'
    const first = await request.get(path).query({ limit: 1 }).expect(200)
    expect(first.headers['cache-control']).toBe('private, no-store')
    const after = first.body.page_info.end_cursor
    const second = await request.get(path).query({ limit: 1, after }).expect(200)
    expect([first.body.results[0].id, second.body.results[0].id]).toEqual(
      expect.arrayContaining(ids),
    )
    expect((await other.get(path).expect(200)).body.results).toEqual([])
    await other.get(path).query({ after }).expect(400)
    await request.get(path).set('Sec-GPC', '1').expect(403)
    await request.get(`/api/v1/users/${sid}/topics/viewed`).expect(401)
  })

  it('reads feed and item history without opening private relations', async () => {
    const sid = v7()
    const request = await sessionRequest(sid)
    const topic = await createTestTopic()
    const feed = await createTestRssFeedWithTiming(topic.id)
    const item = await createTestRssFeedItemWithUrl(feed)
    await upsertRecentlyViewed('rss_feed', feed, sid, null)
    await upsertRecentlyViewed('rss_feed_item', item.id, sid, null)
    for (const [segment, id] of [
      ['rss-feeds', feed],
      ['rss-feed-items', item.id],
    ]) {
      const page = await request.get(`/api/v1/users/me/${segment}/viewed`).expect(200)
      expect(page.headers['cache-control']).toBe('private, no-store')
      expect(page.body.results).toMatchObject([{ id }])
    }
    await request.get('/api/v1/users/me/rss-feed-items/saved').expect(401)
  })
})
