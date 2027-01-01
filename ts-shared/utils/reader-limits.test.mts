import { describe, expect, it } from 'vitest'
import { DEFAULT_READER_LIMITS } from './reader-limits.mts'

describe('reader fallback limits', () => {
  it('bounds automatic scans and keeps inline pages smaller than compact pages', () => {
    const limits = DEFAULT_READER_LIMITS
    for (const value of Object.values(limits)) {
      expect(Number.isSafeInteger(value)).toBe(true)
      expect(value).toBeGreaterThan(0)
    }
    expect(limits.empty_page_limit).toBe(5)
    expect(limits.inline_page_size).toBeLessThan(limits.compact_page_size)
  })
})
