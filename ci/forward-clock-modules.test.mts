import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { collectFailures, failedTestNames } from './forward-clock-report.mts'
import { projectArgsForJob, runForwardClockModules } from './forward-clock.mts'

describe('forward-clock modules', () => {
  it('continues after failure and rejects a green project with no report', () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-'))
    const label = 'forward-clock-junit-backend-modules-60d-shard-1-of-1'
    const directory = join(root.path, label)
    const projects = projectArgsForJob('test-backend-modules').filter(arg => arg !== '--project')
    const run = vi.fn<(args: string[]) => number>(args => {
      const project = args[2]!
      const report = join(directory, `${project.replaceAll('/', '-')}.junit.xml`)
      expect(args.slice(3)).toEqual(['--forward-clock', '--junit', report])
      if (project !== projects[1]) {
        writeFileSync(report, '<testsuites><testcase name="passes"/></testsuites>')
      }
      return project === projects[0] ? 1 : 0
    })
    expect(() => runForwardClockModules(directory, run)).toThrow(projects.slice(0, 2).join(', '))
    expect(run.mock.calls.map(([args]) => args[2])).toEqual(projects)
    expect(collectFailures(root.path)).toEqual([{ label: `${label} / ${projects[0]}`, tests: [] }])
  })

  it('uses shifted exclusions and reports failures beyond the ordinary bail limit', () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-'))
    const dir = 'test-helpers/bun-test'
    mkdirSync(join(root.path, dir), { recursive: true })
    for (const file of ['run.mts', 'suites.mts', 'junit.mts', 'repository-coverage.mts']) {
      copyFileSync(join(dir, file), join(root.path, dir, file))
    }
    writeFileSync(join(root.path, dir, 'preload.mts'), 'export {}')
    mkdirSync(join(root.path, 'ci'))
    const test = {
      name: 'backend-script-units',
      include: ['*.test.mts'],
      exclude: ['excluded.test.mts'],
    }
    writeFileSync(
      join(root.path, 'ci/forward-clock.vitest.config.mts'),
      `export default ${JSON.stringify({ test: { projects: [{ test }] } })}`,
    )
    writeFileSync(join(root.path, 'excluded.test.mts'), "throw new Error('excluded file ran')")
    writeFileSync(
      join(root.path, 'failures.test.mts'),
      "import {test} from 'bun:test'; for(let i=1;i<=4;i++)test('failure '+i,()=>{ throw new Error('expected') })",
    )
    const report = join(root.path, 'report.xml')
    const result = spawnSync(
      'bun',
      ['--no-env-file', `${dir}/run.mts`, test.name, '--forward-clock', '--junit', report],
      { cwd: root.path, encoding: 'utf8' },
    )
    expect(result.status).toBe(1)
    expect(result.stderr).not.toContain('excluded file ran')
    expect(failedTestNames(readFileSync(report, 'utf8'))).toHaveLength(4)
  })
})
