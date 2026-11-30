import { describe, expect, it } from 'vitest'

import { fileSecondsFromReport, mergeReports, parseFreshTimings } from './timings.mts'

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
})

describe('parseFreshTimings', () => {
  const fresh = (generatedAt: string) =>
    JSON.stringify({ generatedAt, seconds: { 'playwright/tests/a.spec.mts': 3 } })

  it('returns the seconds of a recent file', () => {
    expect(parseFreshTimings(fresh('2026-11-28T12:00:00Z'), now)).toEqual({
      'playwright/tests/a.spec.mts': 3,
    })
  })

  it.each([
    ['missing', undefined],
    ['not JSON', '{'],
    ['not an object', '[]'],
    ['no seconds', JSON.stringify({ generatedAt: '2026-11-28T12:00:00Z' })],
    ['stale', fresh('2026-11-01T12:00:00Z')],
    ['no timestamp date', fresh('yesterday')],
    ['empty', JSON.stringify({ generatedAt: '2026-11-28T12:00:00Z', seconds: {} })],
    [
      'negative seconds',
      JSON.stringify({ generatedAt: '2026-11-28T12:00:00Z', seconds: { 'a.spec.mts': -1 } }),
    ],
    [
      'string seconds',
      JSON.stringify({ generatedAt: '2026-11-28T12:00:00Z', seconds: { 'a.spec.mts': '3' } }),
    ],
  ])('rejects %s timings so callers fall back', (_name, text) => {
    expect(parseFreshTimings(text, now)).toBeUndefined()
  })
})
