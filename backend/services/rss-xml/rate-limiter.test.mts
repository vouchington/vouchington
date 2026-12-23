import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { checkRssRateLimit } from './rate-limiter.mts'

describe('checkRssRateLimit', () => {
  it.each(['anon', 'key'] as const)(
    'counts %s requests from one IPv6 /64 network together',
    async identity => {
      const [first, second] = randomUUID().split('-')[0]!.match(/.{4}/g)!
      const results: boolean[] = []
      for (const host of [1, 2, 3, 4]) {
        const ip = `2001:db8:${first}:${second}::${host}`
        const primaryId = identity === 'anon' ? `anon:${ip}` : `key:${randomUUID()}`
        results.push(await checkRssRateLimit(primaryId, ip, 'rss-news'))
      }
      expect(results).toEqual([false, false, false, true])
    },
  )
})
