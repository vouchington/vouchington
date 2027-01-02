import { EventEmitter } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import {
  toolingTestProjectNames,
  toolingWorkflowProjectNames,
} from '../test-helpers/vitest-config/tooling-project-registry.mts'
import { TOOLING_HANG_GRACE_MS } from './tooling-test-hang-watchdog.mts'
import {
  buildToolingTestArgs,
  reportToolingUnfinished,
  runToolingTests,
  runToolingTestsWatched,
  toolingCoverageEnabled,
  type ToolingTestExecutor,
  type ToolingWatchedRunDeps,
} from './tooling-test-runner.mts'

describe('tooling test runner', () => {
  it('uses the local Bun project group for ordinary tooling commands', () => {
    expect(buildToolingTestArgs(['--', '--coverage'], {})).toEqual([
      'bun',
      '--no-env-file',
      'ci/bun-project-group.mts',
      'tooling',
      '--coverage',
    ])
  })

  it('builds one Vitest invocation from the central project registry', () => {
    expect(buildToolingTestArgs(['--', '--bail=3', '--coverage'])).toEqual([
      'vitest',
      'run',
      ...toolingTestProjectNames.flatMap(project => ['--project', project]),
      '--bail=3',
      '--coverage',
    ])
  })

  it('runs only the registered AST suite under Bun in the watched CI step', () => {
    expect(toolingWorkflowProjectNames).toEqual(['static-analysis-ast-grep'])
    expect(buildToolingTestArgs(['--workflow-projects', '--bail=3', '--coverage=true'])).toEqual([
      'bun',
      '--no-env-file',
      'test-helpers/bun-test/run.mts',
      ...toolingWorkflowProjectNames,
      '--bail=3',
      '--coverage',
    ])
  })

  it.each([['--project', 'dev-tools'], ['--project=dev-tools']])(
    'rejects caller-owned project selection: %s',
    (...args) => {
      expect(() => buildToolingTestArgs(args)).toThrow(
        'test:tooling owns project selection through the central registry',
      )
    },
  )

  it.each([
    { code: 17, signal: null },
    { code: null, signal: 'SIGTERM' as const },
  ])('sets tooling coverage scope and preserves executor completion: $signal', result => {
    let invocation: { command: string; args: string[]; env: NodeJS.ProcessEnv } | undefined
    const execute: ToolingTestExecutor = (command, args, env) => {
      invocation = { command, args, env }
      return result
    }

    expect(runToolingTests(['--bail=3'], execute, { KEEP_ME: 'yes' })).toEqual(result)
    expect(invocation).toEqual({
      command: process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
      args: ['exec', './ci/with-node-test-options', ...buildToolingTestArgs(['--bail=3'])],
      env: { KEEP_ME: 'yes', VITEST_COVERAGE_SCOPE: 'tooling' },
    })
  })

  it.each(['--coverage', '--coverage=true'])(
    'treats %s as coverage-enabled for the hang watchdog',
    flag => {
      expect(toolingCoverageEnabled(['exec', flag], {})).toBe(true)
    },
  )

  it('allows quiet gaps between Bun projects but kills after a split terminate-worker marker', async () => {
    let now = 0
    const child = Object.assign(new EventEmitter(), {
      pid: 42,
      stderr: new EventEmitter(),
      stdout: new EventEmitter(),
    })
    let interval: (() => void) | undefined
    let killed: Array<{ pid: number; signal: NodeJS.Signals }> = []
    const deps: ToolingWatchedRunDeps = {
      spawn: (() => child) as unknown as ToolingWatchedRunDeps['spawn'],
      now: () => now,
      setInterval: callback => {
        interval = callback
        return 1
      },
      clearInterval: () => {
        interval = undefined
      },
      killProcessGroup: (pid, signal) => {
        killed = [...killed, { pid, signal }]
        child.emit('close', null, signal)
      },
      onParentSignal: () => {},
      offParentSignal: () => {},
      stderr: { write: () => true },
      stdout: { write: () => true },
    }

    const run = runToolingTestsWatched([], {}, deps)
    child.stderr.emit('data', 'Ran 16 tests across 5 files. [2.31s]\n')
    now += 31_000
    interval?.()
    expect(killed).toEqual([])
    child.stderr.emit('data', 'Ran 3 tests across 2 files. [31.11s]\n')
    child.stderr.emit('data', 'Timeout terminating ')
    child.stdout.emit('data', 'progress\n')
    child.stderr.emit('data', 'forks worker\n')
    now += TOOLING_HANG_GRACE_MS
    interval?.()
    expect(killed).toEqual([{ pid: 42, signal: 'SIGKILL' }])
    await expect(run).resolves.toEqual({ code: null, signal: 'SIGKILL' })
  })

  it('reports unfinished files and top processes from the progress file', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'tooling-progress-')), 'progress.log')
    writeFileSync(
      file,
      '[backend-unit-file] event=start module="a.test.mts"\n' +
        '[backend-unit-file] event=start module="b.test.mts"\n' +
        '[backend-unit-file] event=finish module="a.test.mts" state=passed\n',
    )
    const report = reportToolingUnfinished(file, () => 'PID RSS\n1 2\n')
    expect(report).toContain('[tooling-deadline] 1 test file(s) started and not finished')
    expect(report).toContain('[tooling-deadline] unfinished b.test.mts')
    expect(report).toContain('[tooling-deadline] ps 1 2')
  })

  it('reports when no progress file was recorded', () => {
    expect(reportToolingUnfinished(undefined, () => '')).toContain('[tooling-deadline] 0 test')
    expect(reportToolingUnfinished('/nonexistent/progress.log', () => '')).toBe(
      '[tooling-deadline] no file progress was recorded\n',
    )
  })
})
