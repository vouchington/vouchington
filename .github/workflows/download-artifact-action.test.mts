import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const script = resolve('.github/actions/download-artifact/download-artifact.sh')
const roots: string[] = []

type Fixture = { id: number; name: string; content: string; digest?: string | null }

/** Builds a fake `curl` that serves the artifact list and zip archives from disk. */
function setup(artifacts: Fixture[], hiddenListCalls = 0) {
  const root = mkdtempSync(join(tmpdir(), 'download-artifact-action-'))
  roots.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const served = artifacts.map(artifact => {
    const dir = join(root, `src-${artifact.id}`)
    mkdirSync(dir)
    writeFileSync(join(dir, 'file.txt'), artifact.content)
    const zip = join(root, `${artifact.id}.zip`)
    const made = spawnSync('zip', ['-q', '-j', zip, join(dir, 'file.txt')])
    if (made.status !== 0) throw new Error('zip is required for this test')
    const digest = `sha256:${createHash('sha256').update(readFileSync(zip)).digest('hex')}`
    return {
      id: artifact.id,
      name: artifact.name,
      expired: false,
      digest: artifact.digest === undefined ? digest : artifact.digest,
    }
  })
  writeFileSync(join(root, 'list.json'), JSON.stringify({ artifacts: served }))
  // The first `hiddenListCalls` listings omit the last artifact, like a listing that lags an upload.
  writeFileSync(join(root, 'lagging.json'), JSON.stringify({ artifacts: served.slice(0, -1) }))
  const curl = `#!/usr/bin/env bash
echo "$@" >> "${root}/curl.log"
out=''; url=''; resume=false
while [ $# -gt 0 ]; do
  case "$1" in
    -o|--output) out="$2"; shift 2;;
    --continue-at) [ "$2" = '-' ] || exit 2; resume=true; shift 2;;
    http*) url="$1"; shift;;
    *) shift;;
  esac
done
case "$url" in
  *"/artifacts?"*)
    n=$(( $(cat "${root}/list.count" 2>/dev/null || echo 0) + 1 )); echo $n > "${root}/list.count"
    if [ $n -le ${hiddenListCalls} ]; then cp "${root}/lagging.json" "$out"; else cp "${root}/list.json" "$out"; fi;;
  *"/zip")
    id="\${url%/zip}"
    n=$(( $(cat "${root}/zip.count" 2>/dev/null || echo 0) + 1 )); echo $n > "${root}/zip.count"
    status=$(sed -n "\${n}p" "${root}/zip.statuses" 2>/dev/null); status=\${status:-$(tail -n 1 "${root}/zip.statuses" 2>/dev/null)}; status=\${status:-200}
    zip="${root}/\${id##*/}.zip"
    [ -e "${root}/zip-\${id##*/}.status" ] && status=$(cat "${root}/zip-\${id##*/}.status")
    case "$status" in
      stall)
        if [ "$resume" = true ]; then printf 206; else head -c 64 "$zip" > "$out"; printf 200; fi
        exit 28;;
      206)
        [ "$resume" = true ] && [ -s "$out" ] || exit 2
        offset=$(wc -c < "$out")
        tail -c "+$((offset + 1))" "$zip" >> "$out";;
      200) [ "$resume" = false ] || { printf 200; exit 33; }
      cp "$zip" "$out"
      if [ -e "${root}/corrupt-first" ] && [ $n -eq 1 ]; then echo corrupt >> "$out"; fi
      if [ -e "${root}/corrupt-always" ]; then echo corrupt >> "$out"; fi;; esac
    printf '%s' "$status";;
esac
`
  writeFileSync(join(bin, 'curl'), curl, { mode: 0o755 })
  return { root, bin }
}

function run(root: string, bin: string, env: Record<string, string>) {
  return spawnSync('/bin/bash', [script], {
    encoding: 'utf8',
    cwd: root,
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
      GH_TOKEN: 'token',
      CI_DOWNLOAD_BACKOFF_SECONDS: '0',
      ARTIFACT_REPOSITORY: 'owner/repo',
      ARTIFACT_RUN_ID: '1',
      ARTIFACT_PATH: join(root, 'out'),
      ...env,
    },
  })
}

describe('download-artifact composite action', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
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

  it('rejects a speed floor that would disable stall detection', () => {
    const { root, bin } = setup([{ id: 11, name: 'db', content: 'dump' }])
    const result = run(root, bin, {
      ARTIFACT_NAME: 'db',
      ARTIFACT_MINIMUM_SPEED_BYTES_PER_SECOND: '0',
    })

    expect(result.status).toBe(1)
    expect(existsSync(join(root, 'curl.log'))).toBe(false)
  })

  it.each([
    ['resumes a partial archive', 'stall\n206', 2, 0, undefined],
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

  it.each([
    ['name', { ARTIFACT_NAME: 'lcov' }, 'out/file.txt'],
    ['pattern', { ARTIFACT_PATTERN: 'lcov*' }, 'out/lcov/file.txt'],
  ] as const)('downloads only the newest of two same-named artifacts by %s', (_mode, env, path) => {
    // Older attempt listed first, so a script that downloads every match hits its 500 first.
    const { root, bin } = setup([
      { id: 16615895813, name: 'lcov', content: 'stale' },
      { id: 16617498409, name: 'lcov', content: 'current' },
    ])
    writeFileSync(join(root, 'zip-16615895813.status'), '500')
    const result = run(root, bin, env)

    expect(result.status).toBe(0)
    expect(readFileSync(join(root, path), 'utf8')).toBe('current')
    expect(readFileSync(join(root, 'zip.count'), 'utf8').trim()).toBe('1')
  })

  it('warns instead of failing when a pattern matches nothing, and rejects both selectors', () => {
    const { root, bin } = setup([{ id: 51, name: 'db', content: 'x' }])
    const none = run(root, bin, { ARTIFACT_PATTERN: 'zzz-*' })
    expect(none.status).toBe(0)
    expect(none.stdout).toContain('::warning::No artifacts matched')

    const both = run(root, bin, { ARTIFACT_NAME: 'db', ARTIFACT_PATTERN: 'db' })
    expect(both.status).toBe(1)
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
