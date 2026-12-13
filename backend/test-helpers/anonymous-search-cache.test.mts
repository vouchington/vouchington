import { describe, expect, it } from 'vitest'
import * as anonymousSearchPrefixes from '../services/entity-cache/anonymous-search-prefixes.mts'
import { PLAYWRIGHT_ANONYMOUS_SEARCH_CACHE_PREFIXES } from './anonymous-search-cache.mts'

describe('Playwright reseed', () => {
  it('flushes every anonymous search prefix', () => {
    expect(PLAYWRIGHT_ANONYMOUS_SEARCH_CACHE_PREFIXES.toSorted()).toEqual(
      Object.values(anonymousSearchPrefixes).toSorted(),
    )
  })
})
