import { describe, expect, it, onTestFinished } from 'vitest'
import { acquireTestFutureDateWindow, type TestFutureDateWindow } from '@voucha/test-helpers'

// Each reservation holds one of the four advisory-lock pool connections until it is released, so a
// test keeps at most four open and registers its release right after each acquisition.
function holdWindows(): TestFutureDateWindow[] {
  const held: TestFutureDateWindow[] = []
  onTestFinished(async () => {
    await Promise.all(held.map(window => window.release()))
  })
  return held
}

describe('acquireTestFutureDateWindow', () => {
  it('hands concurrent callers disjoint windows that cover a 30-day read', async () => {
    const held = holdWindows()
    for (let index = 0; index < 3; index++) held.push(await acquireTestFutureDateWindow())

    const ordered = held.toSorted((a, b) => a.start.getTime() - b.start.getTime())
    expect(ordered).toHaveLength(3)
    for (const window of ordered) {
      expect(window.end.getTime() - window.start.getTime()).toBeGreaterThan(31 * 86_400_000)
    }
    expect(ordered[0]!.end.getTime()).toBeLessThanOrEqual(ordered[1]!.start.getTime())
    expect(ordered[1]!.end.getTime()).toBeLessThanOrEqual(ordered[2]!.start.getTime())
  })
})
