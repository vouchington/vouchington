import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const script = '.github/workflows/deploy-gate/decide.sh'
const roots: string[] = []

type Fixture = {
  gateJobs?: { name: string; run_attempt: number; conclusion: string }[]
  runs?: { id: number; head_sha: string }[]
  intentRuns?: number[]
  compare?: string
}

// A fake `gh` that answers each endpoint from a JSON file and applies the script's own --jq filter
// with the real jq, so the filters are exercised too.
function run(fixture: Fixture, env: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'deploy-gate-'))
  roots.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  writeFileSync(join(root, 'gate.json'), JSON.stringify({ jobs: fixture.gateJobs ?? [] }))
  writeFileSync(join(root, 'runs.json'), JSON.stringify({ workflow_runs: fixture.runs ?? [] }))
  writeFileSync(join(root, 'compare.json'), JSON.stringify({ status: fixture.compare ?? 'ahead' }))
  for (const id of fixture.runs?.map(r => r.id) ?? []) {
    const jobs = fixture.intentRuns?.includes(id)
      ? [{ id: 1, name: 'x-deploy-intent', conclusion: 'success' }]
      : [{ id: 2, name: 'x-deploy-intent', conclusion: 'skipped' }]
    writeFileSync(join(root, `jobs-${id}.json`), JSON.stringify({ jobs }))
  }
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env bash
url=$2; [ "$1" = api ] && [ "$2" = --paginate ] && url=$3
for a in "$@"; do if [ "$prev" = --jq ]; then filter=$a; fi; prev=$a; done
case "$url" in
  *"/jobs?filter=all"*) file=gate.json ;;
  *"/workflows/"*) file=runs.json ;;
  *"/compare/"*) file=compare.json ;;
  *"/runs/"*"/jobs?filter=latest"*) id=\${url#*/runs/}; file=jobs-\${id%%/*}.json ;;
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
      INTENT_JOB: 'x-deploy-intent',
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

describe('deploy gate decision', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  it('deploys the first run, with no base, when the gate passed', () => {
    expect(run({ gateJobs: [gated('success')] })).toEqual({ proceed: 'true', base: '' })
  })

  it('skips when the newest attempt of the gate job did not succeed', () => {
    expect(run({ gateJobs: [gated('success', 1), gated('skipped', 2)] }).proceed).toBe('false')
    expect(run({ gateJobs: [] }).proceed).toBe('false')
  })

  it('gates on the whole run conclusion when the route has no gate job', () => {
    expect(run({}, { GATE_JOB: '', TESTS_CONCLUSION: 'success' }).proceed).toBe('true')
    expect(run({}, { GATE_JOB: '', TESTS_CONCLUSION: 'failure' }).proceed).toBe('false')
  })

  it('uses the newest earlier run with a successful intent job as the base, and needs ahead', () => {
    const fixture = {
      gateJobs: [gated('success')],
      runs: [
        { id: 100, head_sha: 'self' },
        { id: 90, head_sha: 'no-intent' },
        { id: 80, head_sha: 'deployed' },
      ],
      intentRuns: [80, 100],
    }
    expect(run({ ...fixture, compare: 'ahead' })).toEqual({ proceed: 'true', base: 'deployed' })
    for (const compare of ['identical', 'behind', 'diverged']) {
      expect(run({ ...fixture, compare })).toEqual({ proceed: 'false', base: 'deployed' })
    }
  })
})
