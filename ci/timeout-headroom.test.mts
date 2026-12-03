import { describe, expect, it } from 'vitest'

import { annotations, slowSteps, slowTests, stepLimits } from './timeout-headroom.mts'

describe('timeout headroom', () => {
  it('warns on tests above half the timeout, naming the duration and limit', () => {
    const xml = `<testsuite>
      <testcase classname="a.spec.mts" name="fast &amp; ok" time="1.2"/>
      <testcase classname="a.spec.mts" name="slow" time="16.5"></testcase>
      <testcase classname="a.spec.mts" name="edge" time="15"/>
    </testsuite>`
    expect(slowTests(xml, 30)).toEqual([
      { kind: 'test', name: 'a.spec.mts > slow', seconds: 16.5, limitSeconds: 30 },
    ])
  })

  it('warns on steps above 80% of timeout-minutes, matching expanded matrix names', () => {
    const limits = stepLimits(
      [
        'jobs:',
        '  t:',
        '    steps:',
        '      - name: Run tests (${{ matrix.shard }})',
        '        timeout-minutes: 9',
        '      - uses: ./.github/actions/build',
        '        timeout-minutes: 2',
        '      - run: echo hi',
      ].join('\n'),
      't',
    )
    const at = (seconds: number) => ({
      started_at: '2026-12-02T00:00:00Z',
      completed_at: new Date(Date.parse('2026-12-02T00:00:00Z') + seconds * 1000).toISOString(),
    })
    const warnings = slowSteps(
      [
        { name: 'Run tests (3)', ...at(440) },
        { name: 'Run ./.github/actions/build', ...at(90) },
        { name: 'Run echo hi', ...at(5) },
      ],
      limits,
    )
    expect(warnings).toEqual([
      { kind: 'step', name: 'Run tests (3)', seconds: 440, limitSeconds: 540 },
    ])
    expect(annotations(warnings)[0]).toBe(
      '::warning title=Timeout headroom::step "Run tests (3)" took 440.0s of its 540s limit (81%25)',
    )
  })
})
