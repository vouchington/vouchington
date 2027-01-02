import { describe, expect, it } from 'vitest'
import { createInlineScrollIntent } from './inline-scroll-intent'
import { passedInlineReadBoundary } from './inline-read-boundary'

const trusted = (timeStamp: number) => ({ timeStamp, isTrusted: true })

describe('touch momentum in the inline reader', () => {
  it('marks crossings after finger lift while the downward fling continues', () => {
    const intent = createInlineScrollIntent(800)
    intent.start(trusted(0), 10)
    intent.scroll(trusted(400), 250, 700)
    intent.scroll(trusted(850), 420, 700)
    intent.scroll(trusted(1250), 520, 700)
    intent.finish()
    expect(
      passedInlineReadBoundary(
        { visible: true, bottom: 25 },
        { visible: false, bottom: -12 },
        intent.recent(1251),
        700,
        150,
      ),
    ).toBe(true)
    intent.scroll(trusted(1600), 580, 700)
    expect(intent.recent(2100)).toBe(false)
  })

  it.each([
    [100, 900],
    [100, 5],
    [1100, 55],
  ])('disarms after a jump, reversal or pause at %i ms and y=%i', (time, y) => {
    const intent = createInlineScrollIntent(800)
    intent.start(trusted(0), 25)
    intent.scroll(trusted(time), y, 700)
    expect(intent.recent(time + 1)).toBe(false)
  })

  it('takes the gesture window from the reader setting', () => {
    const intent = createInlineScrollIntent(100)
    intent.start(trusted(0))
    expect(intent.recent(100)).toBe(true)
    expect(intent.recent(101)).toBe(false)
  })

  it('ignores synthetic movement and history restoration', () => {
    const intent = createInlineScrollIntent(800)
    intent.start(trusted(0), 0)
    intent.scroll({ isTrusted: false, timeStamp: 600 }, 200, 700)
    expect(intent.recent(900)).toBe(false)
    intent.start(trusted(1000), 100)
    intent.reset()
    intent.scroll(trusted(1050), 250, 700)
    expect(intent.recent(1100)).toBe(false)
  })
})
