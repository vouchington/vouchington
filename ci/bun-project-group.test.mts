import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  combineLocalCoverage,
  localGroupAssignments,
  localProjectCommands,
} from './bun-project-group.mts'
import { vitestProjectGroupCommand } from './run-vitest-project-group.mts'

describe('local project groups', () => {
  const file = 'ci/bun-project-group.test.mts'
  it('runs a whole group or exact paths and coverage through the registered Bun launchers', () => {
    expect(vitestProjectGroupCommand('backend-default', [], {})).toEqual({
      command: 'bun',
      args: ['--no-env-file', 'ci/bun-project-group.mts', 'backend-default'],
    })
    expect(
      vitestProjectGroupCommand('tooling', ['--', `./${file}`, '--coverage=true'], {}),
    ).toEqual({
      command: 'bun',
      args: ['--no-env-file', 'ci/bun-project-group.mts', 'tooling', '--coverage', file],
    })
    expect(localProjectCommands('ci-tools', [file], 'reports', true)).toEqual([
      {
        command: 'bun',
        args: [
          '--no-env-file',
          'test-helpers/bun-test/run.mts',
          'ci-tools',
          '--coverage-dir',
          'reports',
          file,
        ],
      },
    ])
  })

  it.each([
    ['web-storybook', [], {}],
    ['web', ['--', '-t', 'pattern'], {}],
    ['web', ['web/.storybook'], {}],
    ['web', ['post-detail-aside-aliases'], {}],
    ['tooling', [file], { VITEST_JUNIT_OUTPUT_FILE: 'report.xml' }],
    ['tooling', [], { VITEST_TIMINGS_REPORT_FILE: 'timings.json' }],
    ['backend', ['--coverage', 'backend/api/route-staff-budget.test.mts'], {}],
  ] as const)('keeps the original Vitest CLI for %s %j %j', (group, args, env) => {
    const result = vitestProjectGroupCommand(group, args, env)
    expect(result.command).toBe('./ci/with-node-test-options')
    expect(result.args.slice(0, 2)).toEqual(['vitest', 'run'])
  })

  it('narrows exact paths to their owners before running credentialed projects', async () => {
    const live = 'backend/agents/appeal-resolution/model.anthropic.test.mts'
    const budget = 'backend/api/route-staff-budget.test.mts'
    await expect(localGroupAssignments('backend', [budget, live])).resolves.toEqual([
      { project: 'backend-platform-stats-cache', files: [budget] },
      { project: 'backend-anthropic', files: [live] },
    ])
    await expect(localGroupAssignments('backend-default', [live])).rejects.toThrow(
      'No matching test files',
    )
  })

  it('keeps each store file in exactly one bounded invocation with a fresh report directory', () => {
    const files = Array.from({ length: 2050 }, (_, i) => `file-${i}.test.mts`)
    const commands = localProjectCommands('backend-data-stores', files, 'stores', false)
    expect(commands.map(({ args }) => args[6])).toEqual(['stores-0', 'stores-1024', 'stores-2048'])
    expect(commands.flatMap(({ args }) => args.slice(7))).toEqual(files)
    expect(commands[0]?.args.slice(0, 6)).toEqual([
      '--no-env-file',
      'test-helpers/bun-test/data-stores.mts',
      '--shared',
      '--workers',
      '3',
      '--reports',
    ])
  })

  it('does not expand a filtered statement budget run to the whole batch', () => {
    const budget = 'backend/api/route-staff-budget.test.mts'
    const cli = 'test-helpers/bun-test/platform-stats.mts'
    expect(
      localProjectCommands('backend-platform-stats-cache', [budget], 'reports', false),
    ).toEqual([{ command: 'bun', args: ['--no-env-file', cli, budget] }])
    expect(localProjectCommands('backend-platform-stats-cache', [], 'reports', true)).toEqual([
      { command: 'bun', args: ['--no-env-file', cli, '--batch', 'reports', '--coverage'] },
    ])
  })

  it('combines fresh LCOV records from ordinary suites and nested store batches', () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'group-lcov-'))
    const target = join(tmp.path, 'coverage')
    const reports = join(tmp.path, 'reports')
    mkdirSync(join(reports, '1', '1'), { recursive: true })
    mkdirSync(join(reports, '0'))
    expect(() => combineLocalCoverage(reports, target)).toThrow('No Bun LCOV reports')
    writeFileSync(join(reports, '0', 'lcov.info'), 'SF:a.ts\nend_of_record')
    writeFileSync(join(reports, '1', '1', 'lcov.info'), 'SF:b.ts\nend_of_record\n')
    combineLocalCoverage(reports, target)
    expect(readFileSync(join(target, 'lcov.info'), 'utf8')).toBe(
      'SF:a.ts\nend_of_record\nSF:b.ts\nend_of_record\n',
    )
  })
})
