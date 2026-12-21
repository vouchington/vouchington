import { describe, it, expect } from 'vitest'
import { cacheValkeyClient } from '@data-stores/valkey'
import { loadScript, registerScript } from '@data-stores/valkey/scripts'
import {
  upsertRecentlyViewed,
  searchRecentlyViewed,
  searchRecentlyViewedPage,
  countRecentlyViewed,
  mergeRecentlyViewed,
} from './store.mts'

describe('mergeRecentlyViewed', () => {
  it('consumes only this session across entity types and keeps the latest scores', async () => {
    const sessionId = crypto.randomUUID()
    const userId = crypto.randomUUID()
    const sessionKey = `recently-viewed:session:topic:${sessionId}`
    const userKey = `recently-viewed:user:topic:${userId}`
    const first = crypto.randomUUID()
    const second = crypto.randomUUID()
    const third = crypto.randomUUID()
    const fourth = crypto.randomUUID()

    try {
      await cacheValkeyClient.zadd(sessionKey, { [first]: 4, [second]: 1, [third]: 2 })
      await cacheValkeyClient.zadd(userKey, { [first]: 1, [second]: 3, [fourth]: 1 })
      await upsertRecentlyViewed('post', first, sessionId, null)
      const owner = { sessionId }
      expect(await countRecentlyViewed('topic', owner)).toBe(3)
      expect(await countRecentlyViewed('topic', { sessionId: userId })).toBe(0)
      const page = await searchRecentlyViewedPage('topic', owner, 2)
      expect(page).toEqual([
        { id: first, score: 4 },
        { id: third, score: 2 },
      ])
      expect(await searchRecentlyViewedPage('topic', owner, 2, page[1])).toEqual([
        { id: second, score: 1 },
      ])

      await mergeRecentlyViewed(userId, sessionId)
      expect(await searchRecentlyViewed('topic', null, userId)).toEqual([
        first,
        second,
        third,
        fourth,
      ])
      expect(await searchRecentlyViewed('post', null, userId)).toEqual([first])
      expect(await countRecentlyViewed('topic', owner)).toBe(0)
      expect(await cacheValkeyClient.ttl(userKey)).toBeGreaterThan(30 * 86400 - 60)
      const otherUser = crypto.randomUUID()
      await mergeRecentlyViewed(otherUser, sessionId)
      expect(await countRecentlyViewed('topic', otherUser)).toBe(0)
    } finally {
      await cacheValkeyClient.unlink([
        sessionKey,
        userKey,
        `recently-viewed:user:post:${userId}`,
        `recently-viewed:session:post:${sessionId}`,
      ])
    }
  })

  it('trims the oldest entries of the combined set', async () => {
    const source = `recently-viewed:session:topic:${crypto.randomUUID()}`
    const destination = `recently-viewed:user:topic:${crypto.randomUUID()}`
    const script = registerScript(loadScript('merge.lua', import.meta.url))
    try {
      await cacheValkeyClient.zadd(source, { oldest: 1, newest: 3 })
      await cacheValkeyClient.zadd(destination, { middle: 2 })
      await cacheValkeyClient.invokeScript(script, {
        keys: [source, destination],
        args: ['60', '2'],
      })
      expect(await cacheValkeyClient.zcard(destination)).toBe(2)
      expect(await cacheValkeyClient.zscore(destination, 'oldest')).toBeNull()
      expect(await cacheValkeyClient.zscore(destination, 'newest')).toBe(3)
    } finally {
      await cacheValkeyClient.unlink([source, destination])
    }
  })
})
