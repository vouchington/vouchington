import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  status?: string
  conclusion?: string
}
type Fixture = {
  gateJobs?: { name: string; run_attempt: number; conclusion: string }[]
  artifacts?: Artifact[]
  earlierRuns?: { id: number; head_sha: string; intent?: string | string[] }[]
  compare?: string
  // Per-baseline compare statuses, keyed by the baseline SHA; others use `compare`.
  compareBy?: Record<string, string>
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
  for (const [base, status] of Object.entries(fixture.compareBy ?? {}))
    write(`compare-${base}.json`, { status })
  for (const earlier of fixture.earlierRuns ?? [])
    if (earlier.intent)
      write(`jobs-${earlier.id}.json`, {
        jobs: [earlier.intent].flat().map((conclusion, index) => ({
          name: 'x-area-deploy-intent',
          run_attempt: index + 1,
          conclusion,
        })),
      })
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
      status: artifact.status ?? 'completed',
      conclusion: artifact.conclusion ?? 'success',
    })
  }
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env bash
url=$2; [ "$1" = api ] && [ "$2" = --paginate ] && url=$3
for a in "$@"; do if [ "$prev" = --jq ]; then filter=$a; fi; prev=$a; done
case "$url" in
  *"/runs/7/jobs?filter=all"*) file=gate.json ;;
  *"/runs/"*"/jobs?filter=all"*) id=\${url##*/runs/}; id=\${id%%/*}; file=jobs-$id.json; [ -f "${root}/$file" ] || file=gate.json ;;
  *"/actions/artifacts?name=deploy-intent-x-area&"*) file=artifacts.json ;;
  *"/actions/runs/"*) id=\${url##*/runs/}; file=run-$id.json ;;
  *"/workflows/main-x.yml/runs?branch=main&status=success"*) file=runs.json ;;
  *"/compare/"*) echo "$url" >> "${root}/compare.log"; base=\${url##*/compare/}; base=\${base%%...*}
    file=compare.json; [ -f "${root}/compare-$base.json" ] && file=compare-$base.json ;;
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
  if (env['MODE'] === 'recheck') return { status: result.status, stdout: result.stdout }
  if (result.status !== 0) throw new Error(result.stderr)
  const comparePath = join(root, 'compare.log')
  const compared = existsSync(comparePath) ? readFileSync(comparePath, 'utf8').trim() : ''
  return Object.assign(
    Object.fromEntries(
      readFileSync(output, 'utf8')
        .trim()
        .split('\n')
        .map(line => line.split('=')),
    ),
    { compared },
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
    expect(run({ ...fixture, compare: 'ahead' })).toMatchObject({
      proceed: 'true',
      base: 'deployed',
    })
    for (const compare of ['identical', 'behind', 'diverged']) {
      expect(run({ ...fixture, compare })).toMatchObject({ proceed: 'false', base: 'deployed' })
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
    expect(run({ ...passing, artifacts })).toMatchObject({ proceed: 'true', base: 'deployed' })
  })

  it('skips artifacts whose run did not finish successfully', () => {
    const artifacts = [
      { run: 90, sha: 'failed-after-intent', conclusion: 'failure' },
      { run: 89, sha: 'in-progress', status: 'in_progress', conclusion: 'null' },
      { run: 80, sha: 'deployed' },
    ]
    expect(run({ ...passing, artifacts })).toMatchObject({ proceed: 'true', base: 'deployed' })
    expect(run({ ...passing, artifacts: artifacts.slice(0, 2), earlierRuns: [] })).toMatchObject({
      proceed: 'true',
      base: '',
    })
  })

  it('excludes only the current run from the fallback, so a re-run of an old run sees newer runs', () => {
    const earlierRuns = [
      { id: 200, head_sha: 'newer', intent: 'success' },
      { id: 100, head_sha: 'self', intent: 'success' },
    ]
    const result = run({ ...passing, earlierRuns, compare: 'behind' })
    expect(result).toMatchObject({ proceed: 'false', base: '' })
    expect(result['compared']).toContain('compare/newer...tested')
  })

  it('compares only the newest run whose intent succeeded, however many declined runs follow the deploy', () => {
    const declined = [6, 5, 4, 3, 2, 1].map(n => ({
      id: 300 + n,
      head_sha: `declined-${n}`,
      intent: n % 2 ? 'skipped' : undefined,
    }))
    const earlierRuns = [
      ...declined,
      { id: 200, head_sha: 'real-deploy', intent: 'success' },
      { id: 150, head_sha: 'older-deploy', intent: 'success' },
    ]
    const compareBy = { 'real-deploy': 'behind' }
    const result = run({ ...passing, earlierRuns, compareBy })
    expect(result).toMatchObject({ proceed: 'false', base: '' })
    expect(result['compared']).toBe('repos/o/r/compare/real-deploy...tested')
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run({ ...passing, earlierRuns, compareBy }, recheck)).toMatchObject({ status: 1 })
    expect(run({ ...passing, earlierRuns })).toMatchObject({ proceed: 'true', base: '' })
  })

  it('uses the newest earlier run as the baseline when none has a successful intent job', () => {
    const earlierRuns = [
      { id: 300, head_sha: 'declined-a', intent: 'skipped' },
      { id: 200, head_sha: 'declined-b' },
    ]
    const result = run({ ...passing, earlierRuns })
    expect(result).toMatchObject({ proceed: 'true', base: '' })
    expect(result['compared']).toBe('repos/o/r/compare/declined-a...tested')
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run({ earlierRuns }, recheck)).toMatchObject({ status: 0 })
  })

  it('skips declined runs at the tested commit when picking the no-intent baseline', () => {
    const earlierRuns = [
      { id: 300, head_sha: 'tested', intent: 'skipped' },
      { id: 200, head_sha: 'declined-b', intent: 'skipped' },
    ]
    const result = run({ ...passing, earlierRuns })
    expect(result).toMatchObject({ proceed: 'true', base: '' })
    expect(result['compared']).toBe('repos/o/r/compare/declined-b...tested')
  })

  it('builds when the only earlier run is at the tested commit and has no intent', () => {
    const earlierRuns = [{ id: 300, head_sha: 'tested', intent: 'skipped' }]
    const result = run({ ...passing, earlierRuns })
    expect(result).toMatchObject({ proceed: 'true', base: '' })
    expect(result['compared']).toBe('')
  })

  describe('with 100 earlier successful runs and no intent job', () => {
    const earlierRuns = Array.from({ length: 100 }, (_, i) => ({
      id: 1000 - i,
      head_sha: `declined-${i}`,
      intent: 'skipped',
    }))

    it('builds when the tested commit is ahead of the newest run', () => {
      const result = run({ ...passing, earlierRuns, compare: 'ahead' })
      expect(result).toMatchObject({ proceed: 'true', base: '' })
      expect(result['compared']).toBe('repos/o/r/compare/declined-0...tested')
    })

    it('declines when the tested commit is an ancestor of the newest run', () => {
      const result = run({ ...passing, earlierRuns, compare: 'behind' })
      expect(result).toMatchObject({ proceed: 'false', base: '' })
      expect(result['compared']).toBe('repos/o/r/compare/declined-0...tested')
    })

    it('fails the recheck when the tested commit is an ancestor of the newest run', () => {
      const recheck = { MODE: 'recheck', GATE_JOB: '' }
      expect(run({ earlierRuns, compare: 'behind' }, recheck)).toMatchObject({ status: 1 })
    })
  })

  it('skips a same-commit run that declined on a failed gate, so a passing retry deploys', () => {
    const earlierRuns = [
      { id: 300, head_sha: 'tested', intent: 'skipped' },
      { id: 200, head_sha: 'deployed', intent: 'success' },
    ]
    expect(run({ ...passing, earlierRuns })).toMatchObject({ proceed: 'true', base: '' })
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run({ earlierRuns }, recheck)).toMatchObject({ status: 0 })
  })

  it('declines a retry of a commit whose own run already recorded intent', () => {
    const earlierRuns = [{ id: 300, head_sha: 'tested', intent: 'success' }]
    const fixture = { earlierRuns, compare: 'identical' }
    expect(run({ ...passing, ...fixture })).toMatchObject({ proceed: 'false', base: '' })
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run(fixture, recheck)).toMatchObject({ status: 1 })
  })

  it('counts a successful intent from any attempt as already deployed', () => {
    const earlierRuns = [{ id: 300, head_sha: 'tested', intent: ['success', 'failure'] }]
    const fixture = { earlierRuns, compare: 'identical' }
    expect(run({ ...passing, ...fixture })).toMatchObject({ proceed: 'false', base: '' })
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run(fixture, recheck)).toMatchObject({ status: 1 })
  })

  it('rechecks freshness: only an ahead commit may record intent', () => {
    const fixture = { artifacts: [{ run: 80, sha: 'deployed' }] }
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run({ ...fixture, compare: 'ahead' }, recheck)).toMatchObject({ status: 0 })
    for (const compare of ['identical', 'behind', 'diverged']) {
      const result = run({ ...fixture, compare }, recheck)
      expect(result).toMatchObject({ status: 1 })
      expect(result['stdout']).toContain('::error::')
    }
    expect(run({}, recheck)).toMatchObject({ status: 0 })
  })

  it('falls back to the newest earlier run for ancestry, with paths counted as changed', () => {
    const earlierRuns = [
      { id: 100, head_sha: 'self' },
      { id: 90, head_sha: 'earlier', intent: 'success' },
    ]
    const fixture = { ...passing, artifacts: [{ run: 88, sha: 'x', event: 'push' }], earlierRuns }
    expect(run(fixture)).toMatchObject({ proceed: 'true', base: '' })
    expect(run({ ...fixture, compare: 'behind' })).toMatchObject({ proceed: 'false', base: '' })
  })

  it('builds when no earlier run of the workflow exists at all', () => {
    expect(run(passing)).toMatchObject({ proceed: 'true', base: '' })
  })
})
