import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const observer = join(
  import.meta.dirname,
  '../backend/data-stores/psql/shared-db-scope-observer.mts',
)
const setup = join(import.meta.dirname, 'vitest.setup.shared-db-scope-guard.mts')

function runGuardedFiles(phase: 'collection' | 'body' | 'teardown' | 'clean') {
  const cwd = mkdtempSync(join(tmpdir(), 'bun-db-guard-'))
  try {
    const guarded = join(cwd, 'guarded.test.mts')
    const clean = join(cwd, 'other.test.mts')
    const report = join(cwd, 'report.xml')
    writeFileSync(
      guarded,
      `
import { afterAll, expect, it } from 'vitest'
import { observeSharedDbScope } from ${JSON.stringify(observer)}
function check(phase) {
  if (phase !== ${JSON.stringify(phase)}) return
  expect(() => observeSharedDbScope('listAvailableNotificationPushIntents', {kind: 'global'})).toThrow(/fixture IDs/)
}
check('collection')
it('checks the scope', () => {
  observeSharedDbScope('listAvailableNotificationPushIntents', {kind: 'ids', ids: ['owned']})
  check('body')
})
afterAll(() => check('teardown'))
`,
    )
    writeFileSync(clean, "import { it } from 'vitest'; it('shares the worker', () => {})")
    const result = spawnSync(
      process.versions.bun ? process.execPath : 'bun',
      [
        '--no-env-file',
        'test',
        '--parallel=1',
        '--no-isolate',
        '--preload',
        setup,
        '--reporter=junit',
        `--reporter-outfile=${report}`,
        guarded,
        clean,
      ],
      { cwd, encoding: 'utf8' },
    )
    if (result.error) throw result.error
    return { status: result.status, output: result.stderr, junit: readFileSync(report, 'utf8') }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

describe('Bun shared database guard', () => {
  it.each(['collection', 'body', 'teardown'] as const)(
    'reports a caught violation during %s',
    phase => {
      const { status, output, junit } = runGuardedFiles(phase)
      expect(status).toBe(1)
      expect(output).toContain('[vitest-shared-db-scope] listAvailableNotificationPushIntents')
      expect(junit).toContain('guarded.test.mts" tests=')
      expect(junit).toContain('other.test.mts" tests="1" assertions="0" failures="0"')
      expect(junit).toContain('<failure type="Error" message="[vitest-shared-db-scope]')
    },
  )

  it('accepts scoped reads', () => {
    const { status, junit } = runGuardedFiles('clean')
    expect(status).toBe(0)
    expect(junit).toContain('tests="2" assertions="0" failures="0" skipped="0"')
  })
})
