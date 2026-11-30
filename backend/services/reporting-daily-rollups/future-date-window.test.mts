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

  it('keeps every other window before the one an unbounded reader holds', async () => {
    const held = holdWindows()
    const reader = await acquireTestFutureDateWindow({ unboundedRead: true })
    held.push(reader)
    const writers: TestFutureDateWindow[] = []
    for (let index = 0; index < 3; index++) {
      const writer = await acquireTestFutureDateWindow()
      held.push(writer)
      writers.push(writer)
    }

    expect(writers).toHaveLength(3)
    for (const writer of writers) {
      expect(writer.end.getTime()).toBeLessThanOrEqual(reader.start.getTime())
    }
  })

  it('makes a second unbounded reader wait for the first to release', async () => {
    const held = holdWindows()
    const first = await acquireTestFutureDateWindow({ unboundedRead: true })
    held.push(first)
    let secondAcquired = false
    const second = acquireTestFutureDateWindow({ unboundedRead: true }).then(window => {
      held.push(window)
      secondAcquired = true
      return window
    })

    // An ordinary reservation started after the second reader finishes while the second is still
    // blocked on the first's lock; that sibling completing is the event to wait for.
    held.push(await acquireTestFutureDateWindow())
    expect(secondAcquired).toBe(false)

    await first.release()
    const window = await second
    expect(secondAcquired).toBe(true)
    expect(window.start.getTime()).toBe(first.start.getTime())
  })
})
