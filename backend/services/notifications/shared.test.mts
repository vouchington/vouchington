import { describe, expect, it } from 'vitest'
import { getPostRouteSlug } from './shared.mts'

describe('getPostRouteSlug', () => {
  it('uses the experience route slug and keeps the existing fallback', () => {
    expect(getPostRouteSlug('experience')).toBe('experience')
    expect(getPostRouteSlug('review')).toBe('review')
    expect(getPostRouteSlug('discussion')).toBe('discussion')
    expect(getPostRouteSlug('unknown')).toBe('discussion')
  })
})
