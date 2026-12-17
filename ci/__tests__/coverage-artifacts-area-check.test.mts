import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'
import { parse } from 'yaml'
import { areaCoverageRules } from '../coverage-area-rules.mts'

const report = 'SF:web/page.tsx\nDA:1,1\nDA:2,0\nend_of_record\n'

describe('coverage-artifacts area-check', () => {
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
