import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectFailures, failedTestNames, missingReports } from './forward-clock-report.mts'
import { projectArgsForJob } from './forward-clock.mts'

describe('forward-clock Bun module reports', () => {
  it('keeps a file name once and distinguishes nested suites', () => {
    expect(
      failedTestNames(
        [
          '<testcase name="passes" file="a.test.mts" classname="suite"/>',
          '<testcase name="fails" file="a.test.mts" classname="a.test.mts"><failure/></testcase>',
          '<testcase name="fails &amp; burns" classname="expiry" file="b.test.mts"><error/></testcase>',
        ].join('\n'),
      ),
    ).toEqual(['a.test.mts > fails', 'b.test.mts > expiry > fails & burns'])
  })

  it('attributes failures and absent reports within a partially uploaded artifact', () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-reports-'))
    const name = 'backend-modules-60d-shard-1-of-1'
    const label = `forward-clock-junit-${name}`
    const dir = join(root.path, label)
    mkdirSync(dir)
    for (const project of projectArgsForJob('test-backend-modules')) {
      if (project === '--project' || project === 'backend-modules') continue
      writeFileSync(join(dir, `${project.replaceAll('/', '-')}.junit.xml`), '<testsuites/>')
    }
    writeFileSync(
      join(dir, 'backend-services-analytics.junit.xml'),
      '<testsuites><testcase name="expires" file="a.test.mts" classname="rollup"><failure/></testcase></testsuites>',
    )
    writeFileSync(join(dir, 'backend-data-stores-analytics.junit.xml'), '')
    expect(collectFailures(root.path)).toEqual([
      { label: `${label} / backend/services/analytics`, tests: ['a.test.mts > rollup > expires'] },
    ])
    expect(missingReports(root.path, [name])).toEqual([
      { label: `${label} / backend-modules`, tests: [] },
      { label: `${label} / backend/data-stores/analytics`, tests: [] },
    ])
  })
})
