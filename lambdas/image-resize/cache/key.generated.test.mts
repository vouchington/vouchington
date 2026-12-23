import { describe, it, expect } from 'vitest'
import { buildCacheKey } from './key.mts'
import { CACHE_VERSION } from '../config.mts'

describe('buildCacheKey', () => {
  it('encodes width, quality, format, version, and the full source path', () => {
    const key = buildCacheKey({
      key: 'users/123/profile/avatar.jpg',
      width: 800,
      quality: 85,
      format: 'webp',
    })

    expect(key).toBe(`users/123/profile/avatar.jpg--w800-q85-fwebp-v${CACHE_VERSION}`)
  })
})
