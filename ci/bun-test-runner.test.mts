import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('Bun project validation', () => {
  it.each([
    { runner: './custom-runner.mts' },
    { browser: { enabled: true } },
    { browser: { enabled: false } },
  ])('rejects unsupported Vitest execution settings before file selection %j', settings => {
    const cwd = mkdtempSync(join(tmpdir(), 'bun-test-project-'))
    try {
      const dir = 'test-helpers/bun-test'
      mkdirSync(join(cwd, dir), { recursive: true })
      for (const file of ['run.mts', 'suites.mts']) {
        copyFileSync(join(dir, file), join(cwd, dir, file))
      }
      const test = { name: 'ci-tools', include: ['**/*.test.mts'], ...settings }
      writeFileSync(
        join(cwd, 'vitest.config.mts'),
        `export default ${JSON.stringify({ test: { projects: [{ test }] } })}`,
      )
      const result = spawnSync('bun', ['--no-env-file', `${dir}/run.mts`, test.name], {
        cwd,
        encoding: 'utf8',
      })
      expect(result.status).toBe(2)
      expect(result.stderr).toContain('ci-tools: unsupported Vitest runner or browser')
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })
})
