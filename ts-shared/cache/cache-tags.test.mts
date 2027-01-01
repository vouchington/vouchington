import { describe, expect, it } from 'vitest'
import { decodeCacheTagPathSegment } from '@vouchington/utils/cache-tags'
import { userTag } from './cache-tags.mts'

describe('userTag', () => {
  it('gives a username the same tag whatever its case', () => {
    expect(userTag('Alice')).toBe('user:alice')
  })

  it('gives a name from a page path the same tag as the stored name', () => {
    expect(userTag(decodeCacheTagPathSegment('%E6%97%A5%E6%9C%AC'))).toBe(userTag('日本'))
  })
})
