import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildTimeRangeFilter } from '../../modules/feed-query-builders/time-range.mts'
import { withSeedAnchorClock } from './seed-clock.mts'

const ANCHOR_MS = Date.UTC(2026, 9, 17, 12)

describe('withSeedAnchorClock', () => {
  // Files share a worker, and other EXPLAIN modules read the anchor once at import.
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('pins Date to noon UTC on the seed anchor day, whatever the wall clock says', async () => {
    vi.stubEnv('EXPLAIN_SEED_ANCHOR_DATE', '2026-10-17')
    const seen = await withSeedAnchorClock(async () => {
      await Promise.resolve()
      return [Date.now(), Date.now()]
    })
    expect(seen).toEqual([ANCHOR_MS, ANCHOR_MS])
  })

  it('gives time-range filters one anchor-derived cutoff', async () => {
    vi.stubEnv('EXPLAIN_SEED_ANCHOR_DATE', '2026-10-17')
    const first = await withSeedAnchorClock(async () => buildTimeRangeFilter('1w', 'posts.id'))
    const second = await withSeedAnchorClock(async () => buildTimeRangeFilter('1w', 'posts.id'))
    expect(first?.values).toEqual(second?.values)
    const cutoffTimestampHex = String(first?.values[0]).replace('-', '').slice(0, 12)
    expect(Number.parseInt(cutoffTimestampHex, 16)).toBe(ANCHOR_MS - 7 * 86_400_000)
  })

  it('restores the clock after the callback throws', async () => {
    vi.stubEnv('EXPLAIN_SEED_ANCHOR_DATE', '2026-10-17')
    await expect(
      withSeedAnchorClock(async () => {
        throw new Error('scenario failed')
      }),
    ).rejects.toThrow('scenario failed')
    expect(Date.now()).not.toBe(ANCHOR_MS)
  })

  it('uses an explicit scale decision instant without changing the ordinary anchor', async () => {
    vi.stubEnv('EXPLAIN_SEED_ANCHOR_DATE', '2026-10-17')
    const scaleInstant = Date.UTC(2030, 0, 1)
    expect(await withSeedAnchorClock(async () => Date.now(), scaleInstant)).toBe(scaleInstant)
    expect(await withSeedAnchorClock(async () => Date.now())).toBe(ANCHOR_MS)
  })
})
