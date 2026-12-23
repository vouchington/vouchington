import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { failedTestNames, missingReports, trackingIssueBody } from './forward-clock-report.mts'
import { forwardClockMatrix, projectArgsForJob } from './forward-clock.mts'

describe('forwardClockMatrix', () => {
  it('shares the unit shards with web API and keeps modules separate at each offset', () => {
    const { include } = forwardClockMatrix(2, [60, 90])
    expect(include.map(entry => `${entry.name} ${entry.shard}`)).toEqual([
      'backend-modules-60d-shard-1-of-1 1/1',
      'backend-unit-60d-shard-1-of-2 1/2',
      'backend-unit-60d-shard-2-of-2 2/2',
      'backend-unit-60d-budget budget',
      'backend-modules-90d-shard-1-of-1 1/1',
      'backend-unit-90d-shard-1-of-2 1/2',
      'backend-unit-90d-shard-2-of-2 2/2',
      'backend-unit-90d-budget budget',
    ])
  })

  it('rejects a shard total that is not a positive integer', () => {
    expect(() => forwardClockMatrix(0)).toThrow('positive integer')
  })
})

describe('projectArgsForJob', () => {
  it('runs web API once alongside the unit projects and never with modules', () => {
    const projects = projectArgsForJob('test-backend-unit')
    expect(projects).toContain('backend-data-stores')
    expect(projects.filter(project => project === 'web-api')).toHaveLength(1)
    expect(projectArgsForJob('test-backend-modules')).not.toContain('web-api')
  })

  it('runs the statement budget project alone, so no other suite shares its database', () => {
    expect(projectArgsForJob('test-backend-unit', 'budget')).toEqual([
      '--project',
      'backend-platform-stats-cache',
    ])
    expect(projectArgsForJob('test-backend-unit', '1/2')).not.toContain(
      'backend-platform-stats-cache',
    )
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
})

describe('missingReports', () => {
  it('lists matrix entries that have no report directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'forward-clock-'))
    mkdirSync(join(root, 'forward-clock-junit-web-api-60d-shard-1-of-1'))
    expect(
      missingReports(root, ['web-api-60d-shard-1-of-1', 'backend-unit-60d-shard-1-of-2']),
    ).toEqual([{ label: 'forward-clock-junit-backend-unit-60d-shard-1-of-2', tests: [] }])
  })
})
