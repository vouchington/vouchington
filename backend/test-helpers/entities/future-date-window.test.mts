import { describe, expect, it, onTestFinished } from 'vitest'
import { acquireTestFutureDateWindow } from './future-date-window.mts'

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

  it('does not hand a held window to another caller until it is released', async () => {
    const held = await acquireTestFutureDateWindow()
    const others: Awaited<ReturnType<typeof acquireTestFutureDateWindow>>[] = []
    onTestFinished(async () => {
      await Promise.all(others.map(window => window.release()))
      await held.release()
    })
    for (let attempt = 0; attempt < 3; attempt++) others.push(await acquireTestFutureDateWindow())
    expect(others.map(window => window.start.getTime())).not.toContain(held.start.getTime())
  })
})
