import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

  // Fake mise that fails the first `failures` calls with `message`, logging each call's args and
  // whether the seeded corrupt download was still cached.
  async function run(
    failures: number,
    options: {
      args?: string[]
      env?: Record<string, string>
      hangFirstCall?: boolean
      message?: string
    } = {},
  ) {
    const {
      args = [],
      env = {},
      hangFirstCall = false,
      message = 'mise error: no checksum entry found',
    } = options
    const dir = await mkdtemp(join(tmpdir(), 'voucha-mise-retry-'))
    testDirs.push(dir)
    const counter = join(dir, 'calls')
    await writeFile(counter, '')
    const cacheSeen = join(dir, 'cache-seen')
    await writeFile(cacheSeen, '')
    const githubPath = join(dir, 'github_path')
    await writeFile(githubPath, '')
    const dataDir = join(dir, 'data')
    const corrupt = join(dataDir, 'downloads', 'tool', 'corrupt.tar.gz')
    await mkdir(join(dataDir, 'downloads', 'tool'), { recursive: true })
    await writeFile(corrupt, 'corrupt')
    const mise = join(dir, 'mise')
    await writeFile(
      mise,
      `#!/usr/bin/env bash
if [ "$1" = bin-paths ]; then echo "/opt/mise/installs/tool/1.0/bin"; exit 0; fi
echo "$*" >> "${counter}"
calls=$(wc -l < "${counter}" | tr -d ' ')
if [ -e "${corrupt}" ]; then echo present >> "${cacheSeen}"; else echo absent >> "${cacheSeen}"; fi
if [ "$calls" -eq 1 ] && [ "${hangFirstCall}" = true ]; then sleep 30; fi
if [ "$calls" -le ${failures} ]; then
  echo "${message} (call $calls)" >&2
  exit 1
fi
`,
    )
    await chmod(mise, 0o755)
    const result = await execFileAsync('/bin/bash', ['./ci/mise-install-with-retry.sh', ...args], {
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => !['GITHUB_ACTIONS', 'GITHUB_TOKEN', 'MISE_GITHUB_TOKEN'].includes(key),
          ),
        ),
        ...env,
        GITHUB_PATH: githubPath,
        MISE_DATA_DIR: dataDir,
        MISE_INSTALL_ATTEMPT_TIMEOUT_SECONDS: hangFirstCall ? '1' : '60',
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
    const cache = (await readFile(cacheSeen, 'utf8')).split('\n').filter(Boolean)
    return { cache, calls, githubPath: await readFile(githubPath, 'utf8'), result }
  }

  it('does not retry when the first attempt succeeds', async () => {
    const { cache, calls, githubPath, result } = await run(0)
    expect(result.ok).toBe(true)
    expect(calls).toHaveLength(1)
    expect(cache).toEqual(['present'])
    expect(githubPath).toBe('/opt/mise/installs/tool/1.0/bin\n')
  })

  it('retries after a failure, logs it, and passes install args through', async () => {
    const { calls, result } = await run(1, {
      args: ['aqua:gitleaks/gitleaks', 'aqua:lycheeverse/lychee'],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected success')
    expect(calls).toEqual([
      'install aqua:gitleaks/gitleaks aqua:lycheeverse/lychee',
      'install aqua:gitleaks/gitleaks aqua:lycheeverse/lychee',
    ])
    expect(result.value.stdout).toContain('attempt 1/2 failed with exit 1')
    expect(result.value.stdout).toContain('no checksum entry found (call 1)')
  })

  it('deletes the cached downloads before the second attempt', async () => {
    const { cache, result } = await run(1, {
      message: 'Checksum mismatch for file corrupt.tar.gz: expected sha256:aaa got sha256:bbb',
    })
    expect(result.ok).toBe(true)
    expect(cache).toEqual(['present', 'absent'])
  })

  it('gives up after two attempts naming the expected and both actual checksums', async () => {
    const { cache, calls, githubPath, result } = await run(99, {
      message: 'Checksum mismatch for file corrupt.tar.gz: expected sha256:aaa got sha256:bbb',
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(result.error).toMatchObject({ code: 1 })
    expect(calls).toHaveLength(2)
    expect(cache).toEqual(['present', 'absent'])
    expect(githubPath).toBe('')
    expect(result.error.stderr).toContain('checksum mismatch on every attempt')
    for (const n of [1, 2]) {
      expect(result.error.stderr).toContain(`attempt-${n}.log:Checksum mismatch`)
      expect(result.error.stderr).toContain(`expected sha256:aaa got sha256:bbb (call ${n})`)
      expect(result.error.stdout).toContain(`attempt ${n}/2 failed`)
    }
  })

  // The message is real mise 2026.11.15 output for a 404 download URL; the script's 4xx match
  // depends on this format.
  it('does not retry an HTTP 4xx response', async () => {
    const { calls, result } = await run(99, {
      message:
        'http:x@1: HTTP status client error (404 Not Found) for url (https://github.com/jdx/mise/releases/download/v0.0.0-nonexistent/x.tar.gz)',
    })
    expect(result.ok).toBe(false)
    expect(calls).toHaveLength(1)
  })

  it('retries an HTTP 429 response', async () => {
    const { calls, result } = await run(1, {
      message: 'HTTP status client error (429 Too Many Requests) for url (https://github.com/x)',
    })
    expect(result.ok).toBe(true)
    expect(calls).toHaveLength(2)
  })

  it('kills a hung attempt at the per-attempt timeout and retries', async () => {
    const { calls, result } = await run(0, { hangFirstCall: true })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected success')
    expect(calls).toHaveLength(2)
    expect(result.value.stderr).toContain('attempt 1 timed out after 1s')
  })

  it('fails before running mise in GitHub Actions without a token', async () => {
    const { calls, result } = await run(0, { env: { GITHUB_ACTIONS: 'true', GITHUB_TOKEN: '' } })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(result.error).toMatchObject({ code: 1 })
    expect(result.error.stderr).toContain('::error::mise install has no GitHub token')
    expect(result.error.stderr).toContain('MISE_GITHUB_TOKEN')
    expect(calls).toHaveLength(0)
  })

  it('runs mise in GitHub Actions with MISE_GITHUB_TOKEN', async () => {
    const { calls, result } = await run(0, {
      env: { GITHUB_ACTIONS: 'true', MISE_GITHUB_TOKEN: 'fake-token' },
    })
    expect(result.ok).toBe(true)
    expect(calls).toHaveLength(1)
  })

  it('runs mise outside GitHub Actions without a token', async () => {
    const { calls, result } = await run(0)
    expect(result.ok).toBe(true)
    expect(calls).toHaveLength(1)
  })
})
