import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function runProject(name: string, settings: object) {
  const cwd = mkdtempSync(join(tmpdir(), 'bun-test-project-'))
  try {
    const dir = 'test-helpers/bun-test'
    mkdirSync(join(cwd, dir), { recursive: true })
    for (const file of ['run.mts', 'suites.mts']) {
      copyFileSync(join(dir, file), join(cwd, dir, file))
    }
    const test = { name, include: ['**/*.test.mts'], ...settings }
    writeFileSync(
      join(cwd, 'vitest.config.mts'),
      `export default ${JSON.stringify({ test: { projects: [{ test }] } })}`,
    )
    return spawnSync('bun', ['--no-env-file', `${dir}/run.mts`, name], {
      cwd,
      encoding: 'utf8',
    })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

describe('Bun project validation', () => {
  it.each([
    { runner: './custom-runner.mts' },
    { browser: { enabled: true } },
    { browser: { enabled: false } },
  ])('rejects unsupported Vitest execution settings before file selection %j', settings => {
    const result = runProject('ci-tools', settings)
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('ci-tools: unsupported Vitest runner or browser')
  })

  const awsPreload = './backend/test-helpers/vitest.setup.aws-emulator.mts'
  const awsSetup = './backend/test-helpers/vitest.setup.aws-emulator-server.mts'
  const webApi = {
    runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
    setupFiles: ['./test-helpers/vitest.setup.shared-db-scope-guard.mts', awsPreload],
    globalSetup: ['./test-helpers/vitest.setup.data-stores.mts', awsSetup],
  }

  it('accepts the guarded web-api project without starting services for an empty selection', () => {
    const result = runProject('web-api', webApi)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('No web-api test files selected.')
  })

  it.each([
    [{ runner: undefined }, 'unsupported Vitest runner'],
    [{ runner: './different.mts' }, 'unsupported Vitest runner'],
    [{ globalSetup: awsSetup }, 'unsupported include, dir or globalSetup'],
    [
      { setupFiles: [awsPreload] },
      'missing preload ./test-helpers/vitest.setup.shared-db-scope-guard.mts',
    ],
    [
      { setupFiles: [webApi.setupFiles[0]] },
      'missing preload ./backend/test-helpers/vitest.setup.aws-emulator.mts',
    ],
  ] as const)('refuses web-api setup drift %j', (override, error) => {
    const result = runProject('web-api', { ...webApi, ...override })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain(error)
  })
})
