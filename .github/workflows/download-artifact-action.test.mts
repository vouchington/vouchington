import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { parse } from 'yaml'
import { afterEach, describe, expect, it } from 'vitest'

import { cleanup, run, setup } from './download-artifact-action.helpers.mts'

describe('download-artifact composite action', () => {
  afterEach(() => {
    cleanup()
  })

  it('extracts one named artifact into the path after verifying its digest', () => {
    const { root, bin } = setup([
      { id: 11, name: 'db', content: 'dump' },
      { id: 12, name: 'other', content: 'no' },
    ])
    const result = run(root, bin, { ARTIFACT_NAME: 'db' })

    expect(result.status).toBe(0)
    expect(readFileSync(join(root, 'out/file.txt'), 'utf8')).toBe('dump')
    expect(readFileSync(join(root, 'curl.log'), 'utf8')).toMatch(
      /--max-time 120 --speed-limit 1048576 --speed-time 20/,
    )
  })

  it('passes a caller-selected positive speed floor to the archive request', () => {
    const { root, bin } = setup([{ id: 11, name: 'db', content: 'dump' }])
    const result = run(root, bin, {
      ARTIFACT_NAME: 'db',
      ARTIFACT_MINIMUM_SPEED_BYTES_PER_SECOND: '1',
    })

    expect(result.status).toBe(0)
    expect(readFileSync(join(root, 'curl.log'), 'utf8')).toMatch(
      /--max-time 120 --speed-limit 1 --speed-time 20/,
    )
  })

  it.each(['ARTIFACT_MINIMUM_SPEED_BYTES_PER_SECOND', 'ARTIFACT_STALL_SECONDS'])(
    'rejects a zero %s, which would disable stall detection',
    variable => {
      const { root, bin } = setup([{ id: 11, name: 'db', content: 'dump' }])
      const result = run(root, bin, { ARTIFACT_NAME: 'db', [variable]: '0' })

      expect(result.status).toBe(1)
      expect(existsSync(join(root, 'curl.log'))).toBe(false)
    },
  )

  it.each([
    ['resumes a partial archive', 'stall\n206', 2, 0, undefined],
    ['restarts after a server error on resume', 'stall\n500\n200', 3, 0, undefined],
    ['restarts on a rejected range', 'stall\n200\n200', 3, 0, undefined],
    ['rejects a bad digest after resuming', 'stall\n206\n200', 3, 1, `sha256:${'0'.repeat(64)}`],
    ['stops after three stalled requests', 'stall', 3, 1, undefined],
  ] as const)('%s', (_label, statuses, attempts, status, digest) => {
    const { root, bin } = setup([{ id: 11, name: 'db', content: 'dump', digest }])
    writeFileSync(join(root, 'zip.statuses'), `${statuses}\n`)
    const result = run(root, bin, { ARTIFACT_NAME: 'db', ARTIFACT_RESUME: 'true' })
    expect(result.status).toBe(status)
    expect(Number(readFileSync(join(root, 'zip.count'), 'utf8'))).toBe(attempts)
    expect(readFileSync(join(root, 'curl.log'), 'utf8')).toMatch(/--continue-at -.*--max-time 150/)
    const output = join(root, 'out/file.txt')
    const extracted = existsSync(output) ? readFileSync(output, 'utf8') : null
    expect(extracted).toBe(status === 0 ? 'dump' : null)
    expect(result.stderr.includes('checksum mismatch on 2 attempts')).toBe(digest !== undefined)
  })

  it('puts each pattern match in its own directory unless merging', () => {
    const { root, bin } = setup([
      { id: 21, name: 'hits-1', content: 'a' },
      { id: 22, name: 'hits-2', content: 'b' },
      { id: 23, name: 'skip', content: 'c' },
    ])
    expect(run(root, bin, { ARTIFACT_PATTERN: 'hits-*' }).status).toBe(0)
    expect(readFileSync(join(root, 'out/hits-1/file.txt'), 'utf8')).toBe('a')
    expect(readFileSync(join(root, 'out/hits-2/file.txt'), 'utf8')).toBe('b')
    expect(existsSync(join(root, 'out/skip'))).toBe(false)
  })

  it('merges pattern matches directly into the path', () => {
    const { root, bin } = setup([{ id: 31, name: 'hits-1', content: 'a' }])
    const result = run(root, bin, { ARTIFACT_PATTERN: 'hits-*', ARTIFACT_MERGE_MULTIPLE: 'true' })

    expect(result.status).toBe(0)
    expect(readFileSync(join(root, 'out/file.txt'), 'utf8')).toBe('a')
  })

  it('fails closed on a digest mismatch, a missing digest, or a missing named artifact', () => {
    const mismatch = setup([
      { id: 41, name: 'db', content: 'x', digest: `sha256:${'0'.repeat(64)}` },
    ])
    const bad = run(mismatch.root, mismatch.bin, { ARTIFACT_NAME: 'db' })
    expect(bad.status).toBe(1)
    expect(bad.stderr).toMatch(
      /checksum mismatch on 2 attempts: expected 0{64}, got [0-9a-f]+ [0-9a-f]+/,
    )
    expect(readFileSync(join(mismatch.root, 'zip.count'), 'utf8').trim()).toBe('2')
    expect(existsSync(join(mismatch.root, 'out'))).toBe(false)

    const bare = setup([{ id: 44, name: 'db', content: 'x', digest: 'sha256:' }])
    const bareRun = run(bare.root, bare.bin, { ARTIFACT_NAME: 'db' })
    expect(bareRun.status).toBe(1)
    expect(bareRun.stderr).toContain('no SHA-256')
    expect(existsSync(join(bare.root, 'zip.count'))).toBe(false)

    const missing = setup([{ id: 42, name: 'db', content: 'x', digest: null }])
    expect(run(missing.root, missing.bin, { ARTIFACT_NAME: 'db' }).stderr).toContain('no SHA-256')

    const absent = setup([{ id: 43, name: 'db', content: 'x' }])
    expect(run(absent.root, absent.bin, { ARTIFACT_NAME: 'nope' }).stderr).toContain(
      'No artifact named nope',
    )
  })

  it('downloads an archive again after one corrupt download', () => {
    const { root, bin } = setup([{ id: 61, name: 'db', content: 'dump' }])
    writeFileSync(join(root, 'corrupt-first'), '')
    const result = run(root, bin, { ARTIFACT_NAME: 'db' })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('DOWNLOAD CHECKSUM MISMATCH')
    expect(readFileSync(join(root, 'zip.count'), 'utf8').trim()).toBe('2')
    expect(readFileSync(join(root, 'out/file.txt'), 'utf8')).toBe('dump')
  })

  it('does not retry an archive download that gets a 404', () => {
    const { root, bin } = setup([{ id: 71, name: 'db', content: 'x' }])
    writeFileSync(join(root, 'zip.statuses'), '404\n')
    const result = run(root, bin, { ARTIFACT_NAME: 'db' })
    expect(result.status).toBe(1)
    expect(readFileSync(join(root, 'zip.count'), 'utf8').trim()).toBe('1')
    expect(existsSync(join(root, 'out'))).toBe(false)
  })

  it('retries an archive download after a 503', () => {
    const { root, bin } = setup([{ id: 72, name: 'db', content: 'ok' }])
    writeFileSync(join(root, 'zip.statuses'), '503\n200\n')
    const result = run(root, bin, { ARTIFACT_NAME: 'db' })
    expect(result.status).toBe(0)
    expect(readFileSync(join(root, 'zip.count'), 'utf8').trim()).toBe('2')
    expect(readFileSync(join(root, 'out/file.txt'), 'utf8')).toBe('ok')
  })

  it('rides out four 503s in a row (#7377)', () => {
    const { root, bin } = setup([{ id: 75, name: 'db', content: 'ok' }])
    writeFileSync(join(root, 'zip.statuses'), '503\n503\n503\n503\n200\n')
    const result = run(root, bin, { ARTIFACT_NAME: 'db' })
    expect(result.status).toBe(0)
    expect(readFileSync(join(root, 'zip.count'), 'utf8').trim()).toBe('5')
  })

  it('stops after five archive attempts when the server keeps failing', () => {
    const { root, bin } = setup([{ id: 73, name: 'db', content: 'x' }])
    writeFileSync(join(root, 'zip.statuses'), '503\n')
    const result = run(root, bin, { ARTIFACT_NAME: 'db' })
    expect(result.status).toBe(1)
    expect(readFileSync(join(root, 'zip.count'), 'utf8').trim()).toBe('5')
    expect(result.stdout).toContain('HTTP 503 (curl exit 0, attempt 5/5)')
  })

  it('fails after two corrupt archive downloads naming the digests', () => {
    const { root, bin } = setup([{ id: 74, name: 'db', content: 'x' }])
    writeFileSync(join(root, 'corrupt-always'), '')
    const result = run(root, bin, { ARTIFACT_NAME: 'db' })
    expect(result.status).toBe(1)
    expect(readFileSync(join(root, 'zip.count'), 'utf8').trim()).toBe('2')
    expect(result.stderr).toMatch(/checksum mismatch on 2 attempts: expected [0-9a-f]{64}, got /)
  })

  it('warns instead of failing when a pattern matches nothing, and rejects both selectors', () => {
    const { root, bin } = setup([{ id: 51, name: 'db', content: 'x' }])
    const none = run(root, bin, { ARTIFACT_PATTERN: 'zzz-*' })
    expect(none.status).toBe(0)
    expect(none.stdout).toContain('::warning::No artifacts matched')

    const both = run(root, bin, { ARTIFACT_NAME: 'db', ARTIFACT_PATTERN: 'db' })
    expect(both.status).toBe(1)
  })

  it('waits for the web runtime, then survives four stalls within the step limit', () => {
    const action = parse(readFileSync('.github/actions/build-web-targets/action.yml', 'utf8')) as {
      runs: { steps: Array<{ name: string; run?: string; env?: Record<string, string> }> }
    }
    const step = action.runs.steps.find(
      candidate => candidate.name === 'Restore shared web build runtime paths',
    )
    // Drop the GitHub expressions; `run` supplies those values.
    const { ARTIFACT_PATH, ARTIFACT_REPOSITORY, ARTIFACT_RUN_ID, GH_TOKEN, ...settings } =
      step?.env ?? {}
    const { root, bin } = setup([{ id: 60, name: 'web-runtime-static-web', content: 'runtime' }], 1)
    writeFileSync(join(root, 'zip.statuses'), 'stall\nstall\nstall\nstall\n206\n')
    const result = run(root, bin, {
      ...settings,
      // No real waits here; the arithmetic below checks the configured ones.
      CI_DOWNLOAD_BACKOFF_SECONDS: '0',
      ARTIFACT_POLL_INTERVAL_SECONDS: '0',
      ARTIFACT_WAIT_TIMEOUT_SECONDS: '2',
    })
    expect(result.status).toBe(0)
    expect(readFileSync(join(root, 'out/file.txt'), 'utf8')).toBe('runtime')
    expect(readFileSync(join(root, 'list.count'), 'utf8').trim()).toBe('2')
    expect(readFileSync(join(root, 'zip.count'), 'utf8').trim()).toBe('5')

    // The defaults are those of the script and ci/curl-to.sh.
    const stall = Number(settings.ARTIFACT_STALL_SECONDS ?? 20)
    const backoff = Number(settings.CI_DOWNLOAD_BACKOFF_SECONDS ?? 5)
    const retries = Number(settings.CI_DOWNLOAD_ATTEMPTS) - 1
    // A stall retries without a wait; a server error waits backoff x attempt.
    const lostSeconds = retries * stall
    const serverErrorWaitSeconds = (backoff * retries * (retries + 1)) / 2
    const limit = 55
    expect(step?.run).toContain(
      `timeout -k 5s ${limit}s bash .github/actions/download-artifact/download-artifact.sh`,
    )
    // At least one more stall window must remain for the last attempt.
    expect(lostSeconds + stall).toBeLessThanOrEqual(limit)
    // Quick server errors use up only their waits.
    expect(serverErrorWaitSeconds).toBeLessThan(limit)

    const requests = readFileSync(join(root, 'curl.log'), 'utf8')
    expect(requests).toContain('--continue-at -')
    expect(requests).toContain(`--speed-limit 524288 --speed-time ${stall}`)
    expect(requests).toMatch(/--max-time 5 .*\/artifacts\?/)
  })

  it('re-reads a lagging listing until every expected artifact appears', () => {
    const { root, bin } = setup(
      [
        { id: 61, name: 'hits-1', content: 'a' },
        { id: 62, name: 'hits-2', content: 'b' },
      ],
      2,
    )
    const result = run(root, bin, {
      ARTIFACT_PATTERN: 'hits-*',
      ARTIFACT_EXPECTED_NAMES: 'hits-1 hits-2',
      ARTIFACT_POLL_INTERVAL_SECONDS: '0',
    })

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('Waiting for artifacts not yet listed: hits-2')
    expect(readFileSync(join(root, 'out/hits-2/file.txt'), 'utf8')).toBe('b')
    expect(readFileSync(join(root, 'list.count'), 'utf8').trim()).toBe('3')
  })

  it('fails naming the missing artifacts once the deadline passes', () => {
    const { root, bin } = setup([{ id: 71, name: 'hits-1', content: 'a' }])
    const result = run(root, bin, {
      ARTIFACT_PATTERN: 'hits-*',
      ARTIFACT_EXPECTED_NAMES: 'hits-1,hits-2',
      ARTIFACT_WAIT_TIMEOUT_SECONDS: '1',
      ARTIFACT_POLL_INTERVAL_SECONDS: '1',
    })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('missing from run 1 after 1s: hits-2.')
    expect(existsSync(join(root, 'out'))).toBe(false)
  })
})
