import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('Bun test network policy', () => {
  it('fails the suite even when the caller handles the denied fetch', () => {
    // Run the expected failure outside our own suite, with the repository preload.
    const result = spawnSync(
      process.versions.bun ? process.execPath : 'bun',
      [
        '--no-env-file',
        'test',
        '--preload',
        './test-helpers/bun-test/preload.mts',
        './test-helpers/bun-test/fixtures/network.mts',
      ],
      { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8' },
    )
    if (result.error) throw result.error
    expect(result.stdout).toContain('Caught policy denial before reaching the fixture')
    expect(result.stderr).toContain(
      'Test network allowlist blocked a DNS lookup for "denied.invalid"',
    )
    expect(result.status).toBe(1)
  })
})
