import { execFile } from 'node:child_process'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'

const execFileAsync = promisify(execFile)

describe('mise-install-with-retry', () => {
  const testDirs: string[] = []

  afterEach(async () => {
    await Promise.all(testDirs.splice(0).map(dir => rm(dir, { force: true, recursive: true })))
  })

  // Fake mise that fails the first `failures` calls, logging each call's args to a file.
  async function run(failures: number, args: string[] = []) {
    const dir = await mkdtemp(join(tmpdir(), 'voucha-mise-retry-'))
    testDirs.push(dir)
    const counter = join(dir, 'calls')
    await writeFile(counter, '')
    const mise = join(dir, 'mise')
    await writeFile(
      mise,
      `#!/usr/bin/env bash
echo "$*" >> "${counter}"
calls=$(wc -l < "${counter}")
if [ "$calls" -le ${failures} ]; then
  echo "mise error: no checksum entry found (call $calls)" >&2
  exit 1
fi
`,
    )
    await chmod(mise, 0o755)
    const result = await execFileAsync('/bin/bash', ['./ci/mise-install-with-retry.sh', ...args], {
      env: {
        ...process.env,
        MISE_INSTALL_BACKOFF_SECONDS: '0',
        PATH: `${dir}:${process.env.PATH ?? ''}`,
      },
    })
      .then(value => ({ ok: true as const, value }))
      .catch((err: unknown) => {
        if (!(err instanceof Error) || !('stdout' in err) || !('stderr' in err)) throw err
        return { error: err, ok: false as const }
      })
    const calls = (await readFile(counter, 'utf8')).split('\n').filter(Boolean)
    return { calls, result }
  }

  it('does not retry when the first attempt succeeds', async () => {
    const { calls, result } = await run(0)
    expect(result.ok).toBe(true)
    expect(calls).toHaveLength(1)
  })

  it('retries after a failure, logs it, and passes install args through', async () => {
    const { calls, result } = await run(1, ['aqua:gitleaks/gitleaks', 'aqua:lycheeverse/lychee'])
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected success')
    expect(calls).toEqual([
      'install aqua:gitleaks/gitleaks aqua:lycheeverse/lychee',
      'install aqua:gitleaks/gitleaks aqua:lycheeverse/lychee',
    ])
    expect(result.value.stdout).toContain('attempt 1/3 failed with exit 1')
    expect(result.value.stderr).toContain('no checksum entry found (call 1)')
  })

  it('gives up after three attempts with every failure logged', async () => {
    const { calls, result } = await run(99)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(result.error).toMatchObject({ code: 1 })
    expect(calls).toHaveLength(3)
    for (const n of [1, 2, 3]) {
      expect(result.error.stderr).toContain(`no checksum entry found (call ${n})`)
      expect(result.error.stdout).toContain(`attempt ${n}/3 failed`)
    }
  })
})
