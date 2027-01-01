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
    for (const file of ['run.mts', 'suites.mts', 'junit.mts', 'repository-coverage.mts']) {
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
  const guarded = {
    runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
    setupFiles: ['./test-helpers/vitest.setup.shared-db-scope-guard.mts', awsPreload],
    globalSetup: ['./test-helpers/vitest.setup.data-stores.mts', awsSetup],
  }

  const migration = './backend/test-helpers/vitest.setup.migration-initializers.mts'
  it.each([
    'web-api',
    'backend-mocks',
    'backend-migration-initializers',
    'backend/analytics-integration',
  ])('accepts guarded %s without starting services for an empty selection', project => {
    const setupFiles =
      project === 'backend-migration-initializers'
        ? [migration, ...guarded.setupFiles]
        : guarded.setupFiles
    const result = runProject(project, { ...guarded, setupFiles })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(`No ${project} test files selected.`)
  })

  it('allows the credentialed presigner only with the store guards and no emulator', () => {
    const workers = './test-helpers/vitest.setup.glide-mq-workers.mts'
    const leak = './test-helpers/vitest.setup.fork-leak-detection.mts'
    const scope = './test-helpers/vitest.setup.shared-db-scope-guard.mts'
    const run = (setupFiles: string[]) =>
      runProject('backend-aws', {
        runner: guarded.runner,
        globalSetup: guarded.globalSetup[0],
        setupFiles,
      })

    const ok = run([scope, workers, leak])
    expect(ok.status).toBe(0)
    expect(ok.stdout).toContain('No backend-aws test files selected.')
    expect(run([scope, workers]).stderr).toContain(`missing preload ${leak}`)
    expect(run([workers, leak]).stderr).toContain(`missing preload ${scope}`)
    expect(run([scope, leak, workers]).stderr).toContain('Expected isolated credentialed tests')
    expect(run([scope, workers, awsPreload, leak]).stderr).toContain(
      'Expected isolated credentialed tests',
    )
  })

  it.each(['backend-anthropic', 'backend-openai'])(
    'requires the emulator and queue guards for %s before starting services',
    project => {
      const workers = './test-helpers/vitest.setup.glide-mq-workers.mts'
      const leak = './test-helpers/vitest.setup.fork-leak-detection.mts'
      const setupFiles = [...guarded.setupFiles, workers, leak]
      const run = (files: string[]) => runProject(project, { ...guarded, setupFiles: files })
      expect(run(setupFiles).status).toBe(0)
      for (const file of setupFiles) {
        expect(run(setupFiles.filter(other => other !== file)).stderr).toContain(
          `missing preload ${file}`,
        )
      }
      expect(run([...guarded.setupFiles, leak, workers]).stderr).toContain(
        'Expected isolated credentialed tests',
      )
    },
  )

  it('rejects late migration mocks before selecting files', () => {
    const result = runProject('backend-migration-initializers', {
      ...guarded,
      setupFiles: [...guarded.setupFiles, migration],
    })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('migration mock must be the first project preload')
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
      { setupFiles: [guarded.setupFiles[0]] },
      'missing preload ./backend/test-helpers/vitest.setup.aws-emulator.mts',
    ],
  ] as const)('refuses web-api setup drift %j', (override, error) => {
    const result = runProject('web-api', { ...guarded, ...override })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain(error)
  })
})
