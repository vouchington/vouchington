import { describe, expect, it } from 'vitest'
import { formatUtcDateTime } from './format.mts'

describe('formatUtcDateTime', () => {
  it('formats the same instant in the requested locale and UTC', () => {
    expect(formatUtcDateTime('2026-01-14T23:30:00Z', 'en-US')).toBe('Jan 14, 2026, 11:30 PM UTC')
    expect(formatUtcDateTime('2026-01-14T23:30:00Z', 'de')).toBe('14. Jan. 2026, 23:30 UTC')
  })
})
