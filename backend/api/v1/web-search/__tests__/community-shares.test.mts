import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestPost,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import {
  sharePostWithFollowers,
  shareRssFeedItemWithFollowers,
} from '@services/follower-distributions'

type Result = { url: { id: string }; endorsements: { signal: string; users: unknown[] }[] }

describe('GET /api/v1/web-search?scope=community shares', () => {
  it('counts shared posts and news only while the sender shows shares to everyone', async () => {
    const [sharer, author, viewer, topic] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestTopic(),
    ])
    const host = `link-${randomUUID()}.com`
    const hostnameId = await insertTestUrlHostname({ hostname: host, is_crawlable: true })
    const urlId = await insertTestUrl({ url: `https://${host}/page`, hostnameId })
    const post = await createTestPost({ user: author, post_type: 'link', url_id: urlId })
    const item = await createTestRssFeedItemWithUrl(await createTestRssFeedWithTiming(topic.id))
    await sharePostWithFollowers(sharer, post.id)
    await shareRssFeedItemWithFollowers(sharer, item.id)

    // Signed-in results are not cached, so the second read sees the changed setting.
    const request = createRequest()
    await request.authenticateAs(viewer)
    const signals = async (query: string, id: string) => {
      const params = new URLSearchParams({ scope: 'community', query })
      const { body } = await request.get(`/api/v1/web-search?${params.toString()}`).expect(200)
      return (body.results as Result[])
        .find(result => result.url.id === id)
        ?.endorsements.map(({ signal, users }) => [signal, users])
    }
    // The item's address ends with the random part of its guid.
    const itemQuery = item.guid.replace('guid-', '')

    expect(await signals(host, urlId)).toEqual([
      ['posted', []],
      ['shared', []],
    ])
    expect(await signals(itemQuery, item.urlId)).toEqual([['shared', []]])

    const settings = createRequest()
    await settings.authenticateAs(sharer)
    await settings
      .patch(`/api/v1/users/${sharer.id}`)
      .send({ shares_visibility: 'followers' })
      .expect(200)

    expect(await signals(host, urlId)).toEqual([['posted', []]])
    expect(await signals(itemQuery, item.urlId)).toBeUndefined()
  })
})
