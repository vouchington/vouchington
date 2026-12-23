import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const script = '.github/workflows/deploy-gate/decide.sh'
const roots: string[] = []

// Tests name commits; the gate sees 40-hex SHAs.
export const sha = (name: string) => createHash('sha1').update(name).digest('hex')
// `built` is the commit the run's title names; by default it is the run's head.
const title = (head: string, built = head) => `Main CI (x) deploy ${sha(built)}`

type Artifact = {
  run: number
  sha: string
  built?: string
  title?: string
  expired?: boolean
  branch?: string
  // What the artifact's run really was, read from the run itself.
  path?: string
  event?: string
  status?: string
  conclusion?: string
}
type IntentAttempt = { conclusion: string; completed_at: string }

type Fixture = {
  gateJobs?: { name: string; run_attempt: number; conclusion: string }[]
  artifacts?: Artifact[]
  earlierRuns?: {
    id: number
    head_sha: string
    built?: string
    title?: string
    updated_at?: string
    intent?: IntentAttempt[]
  }[]
  compare?: string
  // Per-baseline compare statuses, keyed by the baseline SHA; others use `compare`.
  compareBy?: Record<string, string>
}

// Serve raw response bodies so the gate runs its real jq filters.
export function run(fixture: Fixture, env: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'deploy-gate-'))
  roots.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const write = (name: string, value: unknown) =>
    writeFileSync(join(root, name), JSON.stringify(value))
  const jobsPath = join(root, 'jobs.log')
  writeFileSync(jobsPath, '')
  write('gate.json', { jobs: fixture.gateJobs ?? [] })
  write('compare.json', { status: fixture.compare ?? 'ahead' })
  for (const [base, status] of Object.entries(fixture.compareBy ?? {}))
    write(`compare-${sha(base)}.json`, { status })
  for (const earlier of fixture.earlierRuns ?? [])
    if (earlier.intent)
      write(`jobs-${earlier.id}.json`, {
        jobs: earlier.intent.map((attempt, index) => ({
          name: 'x-area-deploy-intent',
          run_attempt: index + 1,
          ...attempt,
        })),
      })
  write('runs.json', {
    workflow_runs: (fixture.earlierRuns ?? []).map(earlier => ({
      id: earlier.id,
      head_sha: sha(earlier.head_sha),
      display_title: earlier.title ?? title(earlier.head_sha, earlier.built),
      updated_at: earlier.updated_at ?? '2026-11-20T10:10:00Z',
    })),
  })
  write('artifacts.json', {
    artifacts: (fixture.artifacts ?? []).map(artifact => ({
      expired: artifact.expired ?? false,
      workflow_run: {
        id: artifact.run,
        head_sha: sha(artifact.sha),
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
      head_sha: sha(artifact.sha),
      display_title: artifact.title ?? title(artifact.sha, artifact.built),
    })
  }
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env bash
if [[ " $* " == *" --jq "* ]]; then echo "Expected a raw GET" >&2; exit 1; fi
if [ -n "$FAIL_FIRST" ] && [ ! -e "${root}/failed" ]; then
  touch "${root}/failed"
  echo '<html>Bad Gateway</html>'
  if [ "$FAIL_FIRST" = malformed ]; then exit 0; fi
  echo "$FAIL_FIRST" >&2
  exit 1
fi
if [ "$1 $2 $3" != "api --method GET" ]; then echo "Expected an explicit GET" >&2; exit 1; fi
url=$4; [ "$url" = --paginate ] && url=$5
case "$url" in
  *"/runs/7/jobs?filter=all"*) file=gate.json ;;
  *"/runs/"*"/jobs?filter=all"*) id=\${url##*/runs/}; id=\${id%%/*}
    echo "$id" >> "${jobsPath}"; file=jobs-$id.json; [ -f "${root}/$file" ] || file=gate.json ;;
  *"/actions/artifacts?name=deploy-intent-x-area&"*) file=artifacts.json ;;
  *"/actions/runs/"*) id=\${url##*/runs/}; file=run-$id.json ;;
  *"/workflows/main-x.yml/runs?branch=main&status=success"*) file=runs.json ;;
  *"/compare/"*) echo "$url" >> "${root}/compare.log"; base=\${url##*/compare/}; base=\${base%%...*}
    file=compare.json; [ -f "${root}/compare-$base.json" ] && file=compare-$base.json ;;
  *) echo "unexpected: $url" >&2; exit 1 ;;
esac
cat "${root}/$file"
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
      TESTS_CONCLUSION: 'success',
      TESTS_RUN_ID: '7',
      WORKFLOW_FILE: 'main-x.yml',
      ...env,
      TESTED_SHA: sha(env['TESTED_SHA'] ?? 'tested'),
    },
  })
  const comparePath = join(root, 'compare.log')
  // Turn SHAs back into the names the test used.
  const names = [
    env['TESTED_SHA'] ?? 'tested',
    ...(fixture.artifacts ?? []).flatMap(item => [item.sha, item.built ?? item.sha]),
    ...(fixture.earlierRuns ?? []).flatMap(item => [item.head_sha, item.built ?? item.head_sha]),
  ]
  const named = (text: string) => names.reduce((out, name) => out.replaceAll(sha(name), name), text)
  const compared = existsSync(comparePath) ? named(readFileSync(comparePath, 'utf8').trim()) : ''
  if (env['MODE'] === 'recheck') return { status: result.status, stdout: result.stdout, compared }
  if (result.status !== 0) throw new Error(result.stderr)
  const outputs = readFileSync(output, 'utf8')
  return {
    proceed: /^proceed=(.*)$/m.exec(outputs)?.[1],
    base: named(/^base=(.*)$/m.exec(outputs)?.[1] ?? 'missing'),
    compared,
    intentRuns: readFileSync(jobsPath, 'utf8').split('\n').filter(Boolean),
  }
}

export function cleanFixtures() {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
}
