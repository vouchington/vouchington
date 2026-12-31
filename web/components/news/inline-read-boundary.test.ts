import { describe, expect, it } from 'vitest'
import { passedInlineReadBoundary } from './inline-read-boundary'

describe('inline reading boundary', () => {
  const visible = { visible: true, bottom: 90 }
  const above = { visible: false, bottom: -20 }
  const below = { visible: false, bottom: 820 }

  it('marks the end crossing above the viewport during a reader scroll', () => {
    expect(passedInlineReadBoundary(visible, above, true, 700)).toBe(true)
  })

  it('ignores setup, reversing direction, and programmatic jumps', () => {
    expect(passedInlineReadBoundary(undefined, above, true, 700)).toBe(false)
    expect(passedInlineReadBoundary(visible, below, true, 700)).toBe(false)
    expect(passedInlineReadBoundary(visible, above, false, 700)).toBe(false)
    expect(passedInlineReadBoundary(visible, { ...above, bottom: -1800 }, true, 700)).toBe(false)
  })
})
