import { describe, expect, it } from 'vitest'

import { failedTestNames, trackingIssueBody } from './forward-clock-report.mts'
import {
  CLOCK_INCOMPATIBLE_TEST_GLOBS,
  excludeArgs,
  forwardClockMatrix,
  projectArgsForJob,
} from './forward-clock.mts'

describe('forwardClockMatrix', () => {
  it('shards only backend-unit and repeats every suite for each offset', () => {
    const { include } = forwardClockMatrix(2, [60, 90])
    expect(include.map(entry => `${entry.name} ${entry.shard}`)).toEqual([
      'web-api-60d-shard-1-of-1 1/1',
      'backend-modules-60d-shard-1-of-1 1/1',
      'backend-unit-60d-shard-1-of-2 1/2',
      'backend-unit-60d-shard-2-of-2 2/2',
      'web-api-90d-shard-1-of-1 1/1',
      'backend-modules-90d-shard-1-of-1 1/1',
      'backend-unit-90d-shard-1-of-2 1/2',
      'backend-unit-90d-shard-2-of-2 2/2',
    ])
  })

  it('rejects a shard total that is not a positive integer', () => {
    expect(() => forwardClockMatrix(0)).toThrow('positive integer')
  })
})

describe('projectArgsForJob', () => {
  it('names the web-api project from the ownership registry', () => {
    expect(projectArgsForJob('test-web-api')).toEqual(['--project', 'web-api'])
  })

  it('rejects a job that owns no project', () => {
    expect(() => projectArgsForJob('test-nothing')).toThrow('no Vitest projects')
  })
})

describe('failedTestNames', () => {
  it('lists failed and errored testcases and skips passing and skipped ones', () => {
    const xml = [
      '<testsuite>',
      '<testcase classname="a.test.mts" name="passes" time="0.1"/>',
      '<testcase classname="a.test.mts" name="fails &amp; burns" time="0.1"><failure message="x">boom</failure></testcase>',
      '<testcase classname="b.test.mts" name="errors"><error message="y"/></testcase>',
      '<testcase classname="b.test.mts" name="skipped"><skipped/></testcase>',
      '</testsuite>',
    ].join('\n')
    expect(failedTestNames(xml)).toEqual(['a.test.mts > fails & burns', 'b.test.mts > errors'])
  })
})

describe('trackingIssueBody', () => {
  it('lists each failing test under its matrix entry and links the run', () => {
    const body = trackingIssueBody(
      [{ label: 'forward-clock-web-api-60', tests: ['a.test.mts > fails'] }],
      'https://github.com/example/runs/1',
      '2026-12-01T00:00:00.000Z',
    )
    expect(body).toContain('### forward-clock-web-api-60')
    expect(body).toContain('- `a.test.mts > fails`')
    expect(body).toContain('Run: https://github.com/example/runs/1')
  })

  it('turns the clock-incompatible globs into --exclude flags', () => {
    const args = excludeArgs()
    expect(args).toHaveLength(CLOCK_INCOMPATIBLE_TEST_GLOBS.length * 2)
    expect(args.filter(arg => arg === '--exclude')).toHaveLength(
      CLOCK_INCOMPATIBLE_TEST_GLOBS.length,
    )
  })
})
