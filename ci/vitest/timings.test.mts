import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import type { ModuleTimingsReport } from '../../test-helpers/vitest-module-timings-reporter.mts'
import { mergeReports } from './timings.mts'

const now = new Date('2026-11-29T12:00:00Z')

// Written by VitestModuleTimingsReporter on a real Vitest 5 run of two files with a 150 ms setup
// file: `setup-heavy` imports for 400 ms and runs a 300 ms beforeAll around a near-instant test,
// and `test-heavy` spends 500 ms inside its test. Vitest's JSON reporter put the first at under
// 1 ms and the second at 501 ms for the same run, which is why files are timed from the module
// lifecycle instead.
const realReport = JSON.parse(
  readFileSync(new URL('fixtures/module-timings-report.json', import.meta.url), 'utf8'),
) as ModuleTimingsReport
const realRoot = '/home/jong/vouchington/.claude/worktrees/agent-a8fce966bed7f3ea3'

describe('mergeReports', () => {
  it('times a setup-heavy file by its import, setup and hooks, not only its test body', () => {
    const { seconds } = mergeReports([realReport], realRoot, now)
    expect(Object.keys(seconds)).toEqual([
      'ci/vitest/.capture/setup-heavy.test.mts',
      'ci/vitest/.capture/test-heavy.test.mts',
    ])
    // 150 ms setup file + 400 ms import + 300 ms beforeAll, against a test body of about 1 ms.
    expect(seconds['ci/vitest/.capture/setup-heavy.test.mts']).toBeGreaterThan(0.85)
    expect(seconds['ci/vitest/.capture/test-heavy.test.mts']).toBeGreaterThan(0.65)
    expect(seconds['ci/vitest/.capture/setup-heavy.test.mts']).toBeGreaterThan(
      seconds['ci/vitest/.capture/test-heavy.test.mts']!,
    )
  })

  it('keys files by repo-relative path, sorted, rounded to milliseconds', () => {
    const merged = mergeReports(
      [
        { modules: [{ moduleId: '/repo/b/z.test.mts', milliseconds: 1234.5678 }] },
        { modules: [{ moduleId: '/repo/a/a.test.mts', milliseconds: 3000 }] },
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
        { modules: [{ moduleId: '/repo/a.test.mts', milliseconds: 1000 }] },
        { modules: [{ moduleId: '/repo/a.test.mts', milliseconds: 1500 }] },
        { modules: [{ moduleId: '/repo/b.test.mts', milliseconds: -800 }] },
      ],
      '/repo',
      now,
    )
    expect(merged.seconds).toEqual({ 'a.test.mts': 2.5, 'b.test.mts': 0 })
  })
})
