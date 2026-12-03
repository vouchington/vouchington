import { describe, expect, it } from 'vitest'

import { fileSecondsFromReport, mergeReports } from './timings.mts'

const now = new Date('2026-11-29T12:00:00Z')

function report(file: string, durations: number[][]) {
  return {
    suites: [
      {
        file,
        suites: [
          {
            specs: durations.map(results => ({
              file,
              tests: [{ results: results.map(duration => ({ duration })) }],
            })),
          },
        ],
      },
    ],
  }
}

describe('fileSecondsFromReport', () => {
  it('sums every test result of a file, including nested suites and retries', () => {
    const seconds = fileSecondsFromReport(report('topics/a.spec.mts', [[1500, 500], [2000]]))
    expect(seconds.get('topics/a.spec.mts')).toBe(4)
  })
})

describe('mergeReports', () => {
  it('keys specs by repo path, sorted, drops non-spec files, and rounds to milliseconds', () => {
    const merged = mergeReports(
      [
        report('z.spec.mts', [[1234.5678]]),
        report('a.spec.mts', [[1000]]),
        report('login.setup.mts', [[9000]]),
      ],
      'playwright/tests',
      now,
    )
    expect(merged).toEqual({
      generatedAt: '2026-11-29T12:00:00.000Z',
      seconds: { 'playwright/tests/a.spec.mts': 1, 'playwright/tests/z.spec.mts': 1.235 },
    })
  })

  it('does not prefix a path that already starts with the test directory', () => {
    const merged = mergeReports(
      [report('playwright/tests/a.spec.mts', [[1000]])],
      'playwright/tests',
      now,
    )
    expect(Object.keys(merged.seconds)).toEqual(['playwright/tests/a.spec.mts'])
  })

  it('keeps the previous timing of a spec whose shard produced no report', () => {
    const merged = mergeReports([report('a.spec.mts', [[3000]])], 'playwright/tests', now, {
      'playwright/tests/a.spec.mts': 1,
      'playwright/tests/failed-shard.spec.mts': 7.5,
    })
    expect(merged.seconds).toEqual({
      'playwright/tests/a.spec.mts': 3,
      'playwright/tests/failed-shard.spec.mts': 7.5,
    })
  })

  it('leaves a spec with no fresh and no previous timing unrecorded', () => {
    const merged = mergeReports([report('a.spec.mts', [[1000]])], 'playwright/tests', now, {})
    expect(Object.keys(merged.seconds)).toEqual(['playwright/tests/a.spec.mts'])
  })

  it('sums a spec split across reports instead of adding it to the previous timing', () => {
    const merged = mergeReports(
      [report('a.spec.mts', [[1000]]), report('a.spec.mts', [[2000]])],
      'playwright/tests',
      now,
      { 'playwright/tests/a.spec.mts': 100 },
    )
    expect(merged.seconds['playwright/tests/a.spec.mts']).toBe(3)
  })
})
