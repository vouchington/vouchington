import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const fixtures: string[] = []

function writeExecutable(path: string, lines: readonly string[]): void {
  writeFileSync(path, `#!/usr/bin/env bash\nset -euo pipefail\n${lines.join('\n')}\n`, {
    mode: 0o755,
  })
}

// The fake docker fails its first `failures` pulls with `pullStatus`; the fake timeout records the
// duration given to each pull and passes the command through, so a 124 or 137 here stands for
// `timeout` itself ending the pull.
function runStartValkey(failures: number, pullStatus: number, pullStderr = 'EOF') {
  const root = mkdtempSync(join(tmpdir(), 'start-valkey-pull-'))
  fixtures.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  writeExecutable(join(bin, 'docker'), [
    'if [[ "${1-}" == "pull" ]]; then',
    '  echo pull >> "$PULL_LOG"',
    '  if [[ "$(wc -l < "$PULL_LOG")" -le "$FAKE_PULL_FAILURES" ]]; then echo "$FAKE_PULL_STDERR" >&2; fi',
    '  if [[ "$(wc -l < "$PULL_LOG")" -le "$FAKE_PULL_FAILURES" ]]; then exit "$FAKE_PULL_STATUS"; fi',
    'fi',
    'if [[ "${1-}" == "port" ]]; then echo 127.0.0.1:49152; fi',
  ])
  writeExecutable(join(bin, 'timeout'), [
    'if [[ "${1-}" == --kill-after=* ]]; then shift; fi',
    'if [[ "${2-}" == "docker" ]]; then echo "$1" >> "$TIMEOUT_LOG"; fi',
    'shift',
    'exec "$@"',
  ])
  const pullLog = join(root, 'pull-log')
  const timeoutLog = join(root, 'timeout-log')
  writeFileSync(timeoutLog, '')
  const summary = join(root, 'summary')
  writeFileSync(pullLog, '')
  const result = spawnSync('/bin/bash', [resolve('ci/build-infra/start-valkey.sh')], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
      VALKEY_IMAGE: 'ghcr.io/example/dependency-valkey@sha256:synthetic-test-digest',
      VALKEY_CONTAINER: 'voucha-valkey-test',
      GITHUB_ENV: join(root, 'github-env'),
      GITHUB_OUTPUT: join(root, 'github-output'),
      GITHUB_STEP_SUMMARY: summary,
      PULL_LOG: pullLog,
      TIMEOUT_LOG: timeoutLog,
      FAKE_PULL_FAILURES: String(failures),
      FAKE_PULL_STATUS: String(pullStatus),
      FAKE_PULL_STDERR: pullStderr,
    },
  })
  const pulls = readFileSync(pullLog, 'utf8').split('\n').filter(Boolean).length
  const timeouts = readFileSync(timeoutLog, 'utf8').split('\n').filter(Boolean)
  return { result, pulls, timeouts, summary: readFileSync(summary, 'utf8') }
}

describe('start-valkey docker pull', () => {
  afterEach(() => {
    for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
  })

  it('retries a fast-failing pull once, warns, and reports a timing line and table', () => {
    const { result, pulls, summary } = runStartValkey(1, 1)

    expect(result.status).toBe(0)
    expect(pulls).toBe(2)
    expect(result.stdout).toContain(
      '::warning::docker pull attempt 1 failed with exit code 1; retrying once\n',
    )
    expect(result.stdout).toMatch(
      /^start-valkey timings: pull=\d+ms run=\d+ms readiness=\d+ms config=\d+ms port=\d+ms$/m,
    )
    expect(summary).toMatch(/\| pull \| \d+ \|/)
  })

  it('stops after the second fast failure', () => {
    const { result, pulls } = runStartValkey(2, 1)

    expect(result.status).toBe(1)
    expect(pulls).toBe(2)
    expect(result.stdout).toContain('::error::docker pull failed on attempt 2 with exit code 1\n')
    expect(result.stdout).toContain('start-valkey timings: pull (failed)=')
  })

  it.each([
    'Error response from daemon: unauthorized: authentication required',
    'Error response from daemon: manifest unknown',
    'Error response from daemon: pull access denied for dependency-valkey',
    'Error response from daemon: not found',
  ])('does not retry a permanent registry error and keeps its stderr visible: %s', stderr => {
    const { result, pulls } = runStartValkey(1, 1, stderr)

    expect(result.status).toBe(1)
    expect(pulls).toBe(1)
    expect(result.stderr).toContain(stderr)
    expect(result.stdout).not.toContain('::warning::')
    expect(result.stdout).toContain('::error::docker pull failed on attempt 1 with exit code 1\n')
  })

  it.each([124, 137])('retries a pull that timed out with exit code %i once', status => {
    const { result, pulls, timeouts } = runStartValkey(1, status)

    expect(result.status).toBe(0)
    expect(pulls).toBe(2)
    expect(result.stdout).toContain(
      `::warning::docker pull attempt 1 failed with exit code ${status}; retrying once\n`,
    )
    // The first attempt is cut at 40s; the second gets what is left of the 90s budget.
    expect(timeouts[0]).toBe('40s')
    expect(Number.parseInt(timeouts[1] ?? '', 10)).toBeGreaterThan(40)
    expect(Number.parseInt(timeouts[1] ?? '', 10)).toBeLessThanOrEqual(90)
  })

  it('stops after a second timeout', () => {
    const { result, pulls } = runStartValkey(2, 124)

    expect(result.status).toBe(124)
    expect(pulls).toBe(2)
    expect(result.stdout).toContain('::error::docker pull failed on attempt 2 with exit code 124\n')
  })
})
