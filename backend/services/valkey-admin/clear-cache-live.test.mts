import { describe, expect, it } from 'vitest'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { clearAllCaches } from './clear-cache.mts'

describe('clearAllCaches', () => {
  it('clears cached community memberships even without loading the membership service', async () => {
    const cache = new ValkeyCache({
      adminGroup: 'communities',
      prefix: 'community-memberships-by-user',
      ttlSeconds: 60,
    })
    const key = crypto.randomUUID()
    await cache.set(key, { stale: true })
    expect(await cache.get(key)).toEqual({ stale: true })
    await clearAllCaches()
    expect(await cache.get(key)).toBeNull()
  })
})
