import { describe, expect, it } from 'vitest'
import { monthAfterAnchorStartMs } from './crawls.mts'

describe('monthAfterAnchorStartMs', () => {
  it('returns the first instant of the next UTC month', () => {
    expect(monthAfterAnchorStartMs(Date.UTC(2026, 10, 30, 8))).toBe(Date.UTC(2026, 11, 1))
  })

  it('crosses a year boundary', () => {
    expect(monthAfterAnchorStartMs(Date.UTC(2026, 11, 31, 8))).toBe(Date.UTC(2027, 0, 1))
  })
})
