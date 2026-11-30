import { describe, expect, it } from 'vitest'

import { mergeReports } from './timings.mts'

const now = new Date('2026-11-29T12:00:00Z')

describe('mergeReports', () => {
  it('keys files by repo-relative path, sorted, using wall time rounded to milliseconds', () => {
    const merged = mergeReports(
      [
        { testResults: [{ name: '/repo/b/z.test.mts', startTime: 1000, endTime: 2234.5678 }] },
        { testResults: [{ name: '/repo/a/a.test.mts', startTime: 5000, endTime: 8000 }] },
      ],
      '/repo',
      now,
    )
    expect(merged).toEqual({
      generatedAt: '2026-11-29T12:00:00.000Z',
      seconds: { 'a/a.test.mts': 3, 'b/z.test.mts': 1.235 },
    })
  })

  it('sums a file that appears in more than one report and never goes negative', () => {
    const merged = mergeReports(
      [
        { testResults: [{ name: '/repo/a.test.mts', startTime: 0, endTime: 1000 }] },
        { testResults: [{ name: '/repo/a.test.mts', startTime: 500, endTime: 2000 }] },
        { testResults: [{ name: '/repo/b.test.mts', startTime: 900, endTime: 100 }] },
      ],
      '/repo',
      now,
    )
    expect(merged.seconds).toEqual({ 'a.test.mts': 2.5, 'b.test.mts': 0 })
  })
})
