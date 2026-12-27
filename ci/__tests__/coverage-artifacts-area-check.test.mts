import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'
import { parse } from 'yaml'
import { areaCoverageRules } from '../coverage-area-rules.mts'

const report = 'SF:web/page.tsx\nDA:1,1\nDA:2,0\nend_of_record\n'

describe('coverage-artifacts area-check', () => {
  const source = 'SF:web/page.tsx\n'
  const covered = `${source}DA:1,1\nDA:2,1\nBRF:0\nBRH:0\nend_of_record\n`
  const missed = covered.replace('DA:2,1', 'DA:2,0')
  const imported = `${source}DA:1,0\nDA:2,0\nDA:3,0\nLF:3\nLH:0\nend_of_record\n`
  const shared = `${source}DA:1,0\nDA:2,0\nLF:2\nLH:0\nend_of_record\n`

  it.each([
    { name: 'ignores extra Bun lines', shard: covered, modules: imported, expected: shared },
    { name: 'retains a shared miss', shard: missed, modules: imported, expected: shared },
    { name: 'retains a Bun-only miss', shard: '', modules: imported, expected: imported },
    {
      name: 'keeps a shared Bun hit and updates totals in a mixed report',
      shard: '',
      modules: `${source}DA:2,1\nDA:3,1\nLF:2\nLH:2\nend_of_record\n${missed}`,
      expected: `${source}DA:2,1\nLF:1\nLH:1\nend_of_record\n${missed}`,
    },
  ])('$name', ({ shard, modules, expected }) => {
    const cwd = mkdtempSync(join(tmpdir(), 'coverage-area-'))
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
    for (const [producer, data] of Object.entries({ modules, shard })) {
      if (!data) continue
      const dir = join(cwd, 'coverage-artifacts', producer)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'lcov.info'), data)
    }
    execFileSync(
      'node',
      [join(import.meta.dirname, '../coverage-area-rules.mts'), 'web', 'base', 'head'],
      { cwd },
    )
    const shardPath = join(cwd, 'coverage-artifacts/shard/lcov.info')
    expect(shard && readFileSync(shardPath, 'utf8')).toBe(shard)
    expect(readFileSync(join(cwd, 'coverage-artifacts/modules/lcov.info'), 'utf8')).toBe(expected)
  })

  it.each([
    { producer: 'web', allowEmpty: false, lcov: report, status: 17 },
    { producer: 'web', allowEmpty: false, lcov: report, status: 0 },
    { producer: 'no-producers', allowEmpty: true, lcov: 'TN:no-producers\n', status: 0 },
  ])(
    'checks the $producer report and returns checker status $status',
    ({ producer, allowEmpty, lcov, status }) => {
      const cwd = mkdtempSync(join(tmpdir(), 'coverage-area-'))
      onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
      symlinkSync(join(import.meta.dirname, '..'), join(cwd, 'ci'), 'dir')
      const directory = join('coverage-artifacts', producer)
      if (!allowEmpty) {
        mkdirSync(join(cwd, directory), { recursive: true })
        writeFileSync(join(cwd, directory, 'lcov.info'), lcov)
      }

      // Capture both inputs before the wrapper's EXIT trap removes the config.
      writeFileSync(
        join(cwd, 'pnpm'),
        `#!/usr/bin/env bash
set -eu
[[ "$*" == "exec no-mistakes check --root . --config $7 --only coverage-patch --only crap" ]]
cp "$7" received.yml
cp "${directory}/lcov.info" received.info
exit ${status}
`,
        { mode: 0o755 },
      )

      const result = spawnSync('bash', ['ci/coverage-artifacts.sh', 'area-check'], {
        cwd,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${cwd}:${process.env.PATH}`,
          RUNNER_TEMP: cwd,
          COVERAGE_AREA: 'web',
          COVERAGE_BASE: 'base-ref',
          COVERAGE_HEAD: 'head-ref',
          COVERAGE_ALLOW_EMPTY: String(allowEmpty),
        },
      })
      expect(result).toMatchObject({ status })
      expect(parse(readFileSync(join(cwd, 'received.yml'), 'utf8'))).toEqual(
        areaCoverageRules('web', 'base-ref', 'head-ref', [join(directory, 'lcov.info')]),
      )
      expect(readFileSync(join(cwd, 'received.info'), 'utf8')).toBe(lcov)
    },
  )
})

describe('mixed coverage reports', () => {
  const source = 'SF:web/page.tsx\n'
  const vitestReport = `${source}DA:1,1\nDA:2,1\nBRF:0\nBRH:0\nend_of_record\n`
  const partial = vitestReport.replace('DA:2,1', 'DA:2,0')
  const bun = `${source}DA:1,1\nDA:2,0\nDA:3,0\nLF:3\nLH:1\nend_of_record\n`

  it.each([
    { name: 'ignores extra Bun lines', shard: vitestReport, modules: bun, passes: true },
    {
      name: 'counts a shared Bun hit',
      shard: partial,
      modules: bun.replace('DA:2,0', 'DA:2,1').replace('LH:1', 'LH:2'),
      passes: true,
    },
    { name: 'rejects a shared miss', shard: partial, modules: bun, passes: false },
    { name: 'rejects a Bun-only miss', shard: '', modules: bun, passes: false },
  ])('$name', ({ shard, modules, passes }) => {
    const cwd = mkdtempSync(join(tmpdir(), 'coverage-diff-'))
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
    const commit = (args: string[]) => {
      execFileSync('git', [
        '-C',
        cwd,
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=test@example.org',
        ...args,
      ])
    }
    commit(['init', '-q'])
    commit(['commit', '--allow-empty', '-qm', 'base'])
    mkdirSync(join(cwd, 'web'))
    writeFileSync(
      join(cwd, 'web/page.tsx'),
      'export const a = 1\nexport const b = 2\nexport const c = 3\n',
    )
    commit(['add', 'web'])
    commit(['commit', '-qm', 'head'])
    symlinkSync(join(import.meta.dirname, '..'), join(cwd, 'ci'), 'dir')
    for (const [producer, data] of Object.entries({ modules, shard })) {
      if (!data) continue
      const dir = join(cwd, 'coverage-artifacts', producer)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'lcov.info'), data)
    }
    const result = spawnSync('bash', ['ci/coverage-artifacts.sh', 'area-check'], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${join(import.meta.dirname, '../../node_modules/.bin')}:${process.env.PATH}`,
        COVERAGE_AREA: 'web',
        COVERAGE_BASE: 'HEAD^',
        COVERAGE_HEAD: 'HEAD',
        COVERAGE_ALLOW_EMPTY: 'false',
      },
    })
    const output = result.stdout + result.stderr
    expect(result.status).toBe(passes ? 0 : 1)
    expect(output.includes('coverage-patch web/page.tsx')).toBe(!passes)
  })
})
