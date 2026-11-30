import { describe, expect, it, onTestFinished } from 'vitest'
import { acquireTestFutureDateWindow } from '@voucha/test-helpers'

describe('acquireTestFutureDateWindow', () => {
  it('hands concurrent callers disjoint windows that cover a 30-day read', async () => {
    const windows = await Promise.all(
      Array.from({ length: 3 }, () => acquireTestFutureDateWindow()),
    )
    onTestFinished(async () => {
      await Promise.all(windows.map(window => window.release()))
    })

    const ordered = windows.toSorted((a, b) => a.start.getTime() - b.start.getTime())
    expect(ordered).toHaveLength(3)
    for (const window of ordered) {
      expect(window.end.getTime() - window.start.getTime()).toBeGreaterThan(31 * 86_400_000)
    }
    expect(ordered[0]!.end.getTime()).toBeLessThanOrEqual(ordered[1]!.start.getTime())
    expect(ordered[1]!.end.getTime()).toBeLessThanOrEqual(ordered[2]!.start.getTime())
  })

  it('keeps every other window before the one an unbounded reader holds', async () => {
    const reader = await acquireTestFutureDateWindow({ unboundedRead: true })
    const writers = await Promise.all(
      Array.from({ length: 5 }, () => acquireTestFutureDateWindow()),
    )
    onTestFinished(async () => {
      await Promise.all(writers.map(window => window.release()))
      await reader.release()
    })

    expect(writers).toHaveLength(5)
    for (const writer of writers) {
      expect(writer.end.getTime()).toBeLessThanOrEqual(reader.start.getTime())
    }
  })

  it('makes a second unbounded reader wait for the first to release', async () => {
    const first = await acquireTestFutureDateWindow({ unboundedRead: true })
    let secondAcquired = false
    const second = acquireTestFutureDateWindow({ unboundedRead: true }).then(window => {
      secondAcquired = true
      return window
    })
    onTestFinished(async () => {
      await first.release()
      await (await second).release()
    })

    // Releasing the first is the event that lets the second through; assert it only after that.
    await first.release()
    const window = await second
    expect(secondAcquired).toBe(true)
    expect(window.start.getTime()).toBe(first.start.getTime())
  })
})
