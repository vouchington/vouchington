import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { onTestFinished, describe, expect, it } from 'vitest'

const execFileAsync = promisify(execFile)

describe('curl-to ci_download_to retries', () => {
  // Fake curl that replays `statuses` in order (the last repeats), counting calls. `stall` is a 200
  // cut off with exit 28. Like real curl, `--fail` writes no error body. The fake sleep only records.
  async function run(statuses: string[], expectedSha256?: string, env: NodeJS.ProcessEnv = {}) {
    const dir = await mkdtemp(join(tmpdir(), 'voucha-curl-to-'))
    onTestFinished(() => rm(dir, { force: true, recursive: true }))
    const counter = join(dir, 'calls')
    await writeFile(counter, '')
    const sleeps = join(dir, 'sleeps')
    await writeFile(sleeps, '')
    await writeFile(join(dir, 'sleep'), `#!/usr/bin/env bash\necho "$1" >> "${sleeps}"\n`)
    await chmod(join(dir, 'sleep'), 0o755)
    await writeFile(
      join(dir, 'curl'),
      `#!/usr/bin/env bash
echo x >> "${counter}"
n=$(wc -l < "${counter}")
statuses=(${statuses.join(' ')})
idx=$((n - 1))
if [ "$idx" -ge "\${#statuses[@]}" ]; then idx=$((\${#statuses[@]} - 1)); fi
status="\${statuses[$idx]}"
fail=false
while [ "$#" -gt 0 ]; do
  if [ "$1" = "--fail" ]; then fail=true; fi
  if [ "$1" = "--output" ]; then shift; output="$1"; fi
  shift
done
if [ "$fail" = true ] && [[ "$status" =~ ^[45] ]]; then printf '%s' "$status"; exit 22; fi
printf 'partial' > "$output"
if [ "$status" = stall ]; then printf 200; exit 28; fi
printf '%s' "$status"
if [ "$status" = 000 ]; then exit 7; fi
`,
    )
    await chmod(join(dir, 'curl'), 0o755)
    const destination = join(dir, 'out.bin')
    const result = await execFileAsync(
      '/bin/bash',
      ['-c', `source ./ci/curl-to.sh; ci_download_to https://example.test/t.tgz "${destination}"`],
      {
        env: {
          ...process.env,
          CI_DOWNLOAD_BACKOFF_SECONDS: '0',
          ...(expectedSha256 === undefined ? {} : { CI_DOWNLOAD_EXPECTED_SHA256: expectedSha256 }),
          PATH: `${dir}:${process.env.PATH ?? ''}`,
          ...env,
        },
      },
    )
      .then(value => ({ ok: true as const, value }))
      .catch((err: unknown) => {
        if (!(err instanceof Error) || !('stdout' in err) || typeof err.stdout !== 'string')
          throw err
        return {
          stderr: 'stderr' in err && typeof err.stderr === 'string' ? err.stderr : '',
          stdout: err.stdout,
          ok: false as const,
        }
      })
    const calls = (await readFile(counter, 'utf8')).split('\n').filter(Boolean).length
    const waits = (await readFile(sleeps, 'utf8')).split('\n').filter(Boolean)
    return { calls, destination, result, waits }
  }

  it('retries a non-2xx status that curl reports with exit 0, then succeeds', async () => {
    const { calls, destination, result } = await run(['618', '200'])
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected success')
    expect(calls).toBe(2)
    expect(result.value.stdout).toContain('HTTP 618 (curl exit 0, attempt 1/2)')
    await expect(readFile(destination, 'utf8')).resolves.toBe('partial')
  })

  it('retries a transport failure', async () => {
    const { calls, result } = await run(['000', '200'])
    expect(result.ok).toBe(true)
    expect(calls).toBe(2)
  })

  it('gives up after two attempts with every failure logged', async () => {
    const { calls, destination, result } = await run(['618', '503', '000'])
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(calls).toBe(2)
    expect(result.stdout).toContain('HTTP 618 (curl exit 0, attempt 1/2)')
    expect(result.stdout).toContain('HTTP 503 (curl exit 0, attempt 2/2)')
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  const resumeEnv = {
    CI_DOWNLOAD_ATTEMPTS: '3',
    CI_DOWNLOAD_BACKOFF_SECONDS: '2',
    CI_DOWNLOAD_RESUME: 'true',
  }

  it('retries a stalled resumable download without a wait', async () => {
    const { calls, result, waits } = await run(['stall', 'stall', '200'], undefined, resumeEnv)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected success')
    expect(calls).toBe(3)
    expect(waits).toEqual([])
    expect(result.value.stdout).toContain('(curl exit 28, attempt 1/3), 7 bytes received so far')
  })

  it('still waits after a 503 in resume mode', async () => {
    const { calls, result, waits } = await run(['503', '503', '200'], undefined, resumeEnv)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected success')
    expect(calls).toBe(3)
    expect(waits).toEqual(['2', '4'])
    expect(result.value.stdout).toContain('(curl exit 22, attempt 1/3), 0 bytes received so far')
  })

  it('waits after a stall outside resume mode and reports no bytes', async () => {
    const { result, waits } = await run(['stall', '200'], undefined, {
      CI_DOWNLOAD_BACKOFF_SECONDS: '2',
    })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('expected success')
    expect(waits).toEqual(['2'])
    expect(result.value.stdout).toContain('(curl exit 28, attempt 1/2)')
    expect(result.value.stdout).not.toContain('bytes received')
  })

  it.each(['400', '403', '404'])('does not retry a deterministic %s', async status => {
    const { calls, result } = await run([status])
    expect(result.ok).toBe(false)
    expect(calls).toBe(1)
  })

  it.each(['408', '429', '500', '618'])('retries a transient %s', async status => {
    const { calls, result } = await run([status, '200'])
    expect(result.ok).toBe(true)
    expect(calls).toBe(2)
  })

  const wrongSha256 = 'a'.repeat(64)
  // The fake curl always writes "partial".
  const partialSha256 = createHash('sha256').update('partial').digest('hex')

  it('accepts a download that matches the expected sha256 on the first attempt', async () => {
    const { calls, result } = await run(['200'], partialSha256)
    expect(result.ok).toBe(true)
    expect(calls).toBe(1)
  })

  it('downloads again after a checksum mismatch and fails naming every digest', async () => {
    const { calls, destination, result } = await run(['200'], wrongSha256)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(calls).toBe(2)
    expect(result.stdout).toContain('DOWNLOAD CHECKSUM MISMATCH')
    expect(result.stderr).toContain(
      `checksum mismatch on 2 attempts: expected ${wrongSha256}, got ${partialSha256} ${partialSha256}`,
    )
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('does not refetch a 404 even when a digest is expected', async () => {
    const { calls, result } = await run(['404'], wrongSha256)
    expect(result.ok).toBe(false)
    expect(calls).toBe(1)
  })

  it.each(['', 'aaaa', 'A'.repeat(64)])(
    'refuses a set but invalid expected sha256 %j without downloading',
    async invalid => {
      const { calls, result } = await run(['200'], invalid)
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error('expected failure')
      expect(calls).toBe(0)
      expect(result.stderr).toContain('CI_DOWNLOAD_EXPECTED_SHA256 must be 64 lowercase hex digits')
    },
  )
})
