import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const script = '.github/workflows/deploy-gate/decide.sh'
const roots: string[] = []

type Artifact = {
  run: number
  sha: string
  expired?: boolean
  branch?: string
  // What the artifact's run really was, read from the run itself.
  path?: string
  event?: string
}
type Fixture = {
  gateJobs?: { name: string; run_attempt: number; conclusion: string }[]
  artifacts?: Artifact[]
  earlierRuns?: { id: number; head_sha: string }[]
  compare?: string
}

// A fake `gh` that answers each endpoint from a JSON file and applies the script's own --jq filter
// with the real jq, so the filters are exercised too.
function run(fixture: Fixture, env: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'deploy-gate-'))
  roots.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const write = (name: string, value: unknown) =>
    writeFileSync(join(root, name), JSON.stringify(value))
  write('gate.json', { jobs: fixture.gateJobs ?? [] })
  write('compare.json', { status: fixture.compare ?? 'ahead' })
  write('runs.json', { workflow_runs: fixture.earlierRuns ?? [] })
  write('artifacts.json', {
    artifacts: (fixture.artifacts ?? []).map(artifact => ({
      expired: artifact.expired ?? false,
      workflow_run: {
        id: artifact.run,
        head_sha: artifact.sha,
        head_branch: artifact.branch ?? 'main',
      },
    })),
  })
  for (const artifact of fixture.artifacts ?? []) {
    write(`run-${artifact.run}.json`, {
      path: artifact.path ?? '.github/workflows/main-x.yml',
      event: artifact.event ?? 'workflow_run',
    })
  }
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env bash
url=$2; [ "$1" = api ] && [ "$2" = --paginate ] && url=$3
for a in "$@"; do if [ "$prev" = --jq ]; then filter=$a; fi; prev=$a; done
case "$url" in
  *"/jobs?filter=all"*) file=gate.json ;;
  *"/actions/artifacts?name=deploy-intent-x-area&"*) file=artifacts.json ;;
  *"/actions/runs/"*) id=\${url##*/runs/}; file=run-$id.json ;;
  *"/workflows/main-x.yml/runs?branch=main&status=success"*) file=runs.json ;;
  *"/compare/"*) file=compare.json ;;
  *) echo "unexpected: $url" >&2; exit 1 ;;
esac
jq -r "$filter" "${root}/$file"
`,
    { mode: 0o755 },
  )
  const output = join(root, 'output')
  writeFileSync(output, '')
  const result = spawnSync('/bin/bash', ['--noprofile', '--norc', script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env['PATH'] ?? ''}`,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_OUTPUT: output,
      GATE_JOB: 'x-deploy-gate',
      AREA: 'x-area',
      SELF_RUN_ID: '100',
      TESTED_SHA: 'tested',
      TESTS_CONCLUSION: 'success',
      TESTS_RUN_ID: '7',
      WORKFLOW_FILE: 'main-x.yml',
      ...env,
    },
  })
  if (result.status !== 0) throw new Error(result.stderr)
  return Object.fromEntries(
    readFileSync(output, 'utf8')
      .trim()
      .split('\n')
      .map(line => line.split('=')),
  )
}

const gated = (conclusion: string, attempt = 1) => ({
  name: 'x-deploy-gate',
  run_attempt: attempt,
  conclusion,
})
const passing = { gateJobs: [gated('success')] }

describe('deploy gate decision', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  it('skips when the newest attempt of the gate job did not succeed', () => {
    expect(run({ gateJobs: [gated('success', 1), gated('skipped', 2)] }).proceed).toBe('false')
    expect(run({ gateJobs: [] }).proceed).toBe('false')
  })

  it('gates on the whole run conclusion when the route has no gate job', () => {
    expect(run({}, { GATE_JOB: '', TESTS_CONCLUSION: 'success' }).proceed).toBe('true')
    expect(run({}, { GATE_JOB: '', TESTS_CONCLUSION: 'failure' }).proceed).toBe('false')
  })

  it('uses the newest valid artifact run as the baseline and needs ahead of it', () => {
    const fixture = { ...passing, artifacts: [{ run: 80, sha: 'deployed' }] }
    expect(run({ ...fixture, compare: 'ahead' })).toEqual({ proceed: 'true', base: 'deployed' })
    for (const compare of ['identical', 'behind', 'diverged']) {
      expect(run({ ...fixture, compare })).toEqual({ proceed: 'false', base: 'deployed' })
    }
  })

  it('skips artifacts that are expired, off main, or from another workflow or event', () => {
    const artifacts = [
      { run: 90, sha: 'expired', expired: true },
      { run: 89, sha: 'branch', branch: 'topic' },
      { run: 88, sha: 'other-workflow', path: '.github/workflows/main-y.yml' },
      { run: 87, sha: 'push-event', event: 'push' },
      { run: 80, sha: 'deployed' },
    ]
    expect(run({ ...passing, artifacts })).toEqual({ proceed: 'true', base: 'deployed' })
  })

  it('falls back to the newest earlier run for ancestry, with paths counted as changed', () => {
    const earlierRuns = [
      { id: 100, head_sha: 'self' },
      { id: 90, head_sha: 'earlier' },
    ]
    const fixture = { ...passing, artifacts: [{ run: 88, sha: 'x', event: 'push' }], earlierRuns }
    expect(run(fixture)).toEqual({ proceed: 'true', base: '' })
    expect(run({ ...fixture, compare: 'behind' })).toEqual({ proceed: 'false', base: '' })
  })

  it('builds when no earlier run of the workflow exists at all', () => {
    expect(run(passing)).toEqual({ proceed: 'true', base: '' })
  })
})
