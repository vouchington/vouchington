import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const backend = resolve('.github/actions/build-backend-images')
const action = parse(readFileSync(join(backend, 'action.yml'), 'utf8')) as {
  runs: { steps: { id?: string; env?: Record<string, string> }[] }
}
const fixtures: string[] = []

function createFixture() {
  const root = mkdtempSync(join(tmpdir(), 'image-script-deadlines-'))
  fixtures.push(root)
  mkdirSync(join(root, 'bin'))
  return root
}

function executable(root: string, name: string, lines: string[]) {
  writeFileSync(join(root, 'bin', name), `#!/usr/bin/env bash\n${lines.join('\n')}\n`, {
    mode: 0o755,
  })
}

function environment(root: string, env: Record<string, string>) {
  return {
    ...process.env,
    FIXTURE: root,
    RUNNER_TEMP: root,
    ...env,
    PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH ?? ''}`,
  }
}

function removeFixtures() {
  for (const root of fixtures.splice(0)) rmSync(root, { recursive: true, force: true })
}

describe('Trivy install under its step deadline', () => {
  const deadline = Number(
    action.runs.steps.find(step => step.id === 'install-trivy')?.env?.DEADLINE_SECONDS,
  )
  const archiveBytes = 50_304_278
  // The slowest link whose archive download must still finish across both attempts.
  const slowestHealthyBytesPerSecond = 2_600_000
  // The other download and the extraction, which take about 2 s together on a healthy run.
  const healthySeconds = 5
  afterEach(removeFixtures)

  const archive = 'first half\nsecond half\n'
  const digest = createHash('sha256').update(archive).digest('hex')

  // Runs the install with a curl that records each attempt's effective cap, then serves the file.
  function install(curl: string[]) {
    const root = createFixture()
    executable(root, 'curl', [
      'resume=no',
      'while [ "$#" -gt 1 ]; do',
      '  case "$1" in --output) out=$2 ;; --max-time) cap=$2 ;; --continue-at) resume=yes ;; esac',
      '  shift',
      'done',
      'echo "$cap $1 $resume" >> "$FIXTURE/attempts"',
      'if [[ "$1" == *checksums.txt ]]; then',
      `  body() { for os in Linux macOS; do for arch in ARM64 64bit; do echo "${digest}  trivy_0.0.0-test_$os-$arch.tar.gz"; done; done; }`,
      'else',
      "  body() { printf 'first half\\nsecond half\\n'; }",
      'fi',
      ...curl,
      'body > "$out"',
      'printf 200',
    ])
    executable(root, 'sleep', ['echo "$1" >> "$FIXTURE/sleeps"'])
    executable(root, 'tar', ['echo trivy > "$RUNNER_TEMP/trivy"'])

    const result = spawnSync('/bin/bash', [join(backend, 'install-trivy.sh')], {
      encoding: 'utf8',
      env: environment(root, {
        HOME: root,
        GITHUB_PATH: join(root, 'github-path'),
        GITHUB_WORKSPACE: process.cwd(),
        TRIVY_VERSION: '0.0.0-test',
      }),
    })
    const attempts = readFileSync(join(root, 'attempts'), 'utf8')
      .trim()
      .split('\n')
      .map(line => {
        const [cap, url = '', resume] = line.split(' ')
        return { cap: Number(cap), url, resume }
      })
    const backoff = Number(readFileSync(join(root, 'sleeps'), 'utf8').trim())
    return { result, attempts, backoff }
  }

  it.each(['checksums.txt', '.tar.gz'])('retries a stalled %s download in time', stalled => {
    const { result, attempts, backoff } = install([
      `if [[ "$1" == *${stalled} ]] && [ ! -e "$FIXTURE/stalled" ]; then`,
      '  touch "$FIXTURE/stalled"; printf 000; exit 28',
      'fi',
    ])

    expect(result).toMatchObject({ status: 0 })
    const retried = attempts.filter(attempt => attempt.url.endsWith(stalled))
    expect(retried).toHaveLength(2)
    expect(retried[0]!.cap + backoff + retried[1]!.cap + healthySeconds).toBeLessThanOrEqual(
      deadline,
    )
  })

  it('continues a partly saved archive on a slow link and verifies it', () => {
    // Every attempt saves half the archive and times out, unless it continues from the saved half.
    const { result, attempts } = install([
      'if [[ "$1" == *.tar.gz ]]; then',
      '  if [ "$resume" = yes ]; then body | tail -n 1 >> "$out"; printf 206; exit 0; fi',
      '  body | head -n 1 > "$out"; printf 200; exit 28',
      'fi',
    ])

    expect(result).toMatchObject({ status: 0 })
    const downloads = attempts.filter(attempt => attempt.url.endsWith('.tar.gz'))
    expect(downloads.map(attempt => attempt.resume)).toEqual(['no', 'yes'])
    const transferSeconds = downloads.reduce((sum, attempt) => sum + attempt.cap, 0)
    expect(transferSeconds * slowestHealthyBytesPerSecond).toBeGreaterThanOrEqual(archiveBytes)
  })
})

// The step's `timeout` signals the script's process group, so the test signals the group itself:
// the exit status of a signalled `timeout` differs between GNU coreutils and uutils.
async function terminateWhileWaiting(script: string, root: string, env: Record<string, string>) {
  const child = spawn('/bin/bash', [join(backend, script), 'fixture-image', 'never logged'], {
    detached: true,
    env: environment(root, env),
  })
  let output = ''
  let signalled = false
  const read = (chunk: Buffer) => {
    output += chunk.toString()
    if (signalled || !output.includes('WAITING')) return
    signalled = true
    spawnSync('kill', ['-s', 'TERM', '--', `-${child.pid}`])
  }
  child.stdout.on('data', read)
  child.stderr.on('data', read)
  const status = await new Promise(done => {
    child.on('close', done)
  })
  return { output, signalled, status }
}

describe.each([
  ['api-smoke.sh', ['voucha-api-server-', 'voucha-api-postgres-']],
  ['worker-cpu-smoke.sh', ['voucha-worker-cpu-']],
  ['worker-io-smoke.sh', ['voucha-worker-io-']],
  ['deployed-boot-smoke.sh', ['voucha-deployed-boot-']],
])('%s when its deadline terminates it', (script, containers) => {
  afterEach(removeFixtures)

  it('prints the container logs before removing the containers', async () => {
    const root = createFixture()
    executable(root, 'docker', [
      'case "$1" in',
      '  inspect) echo true ;;',
      '  logs) if [ ! -e "$FIXTURE/removed-$2" ]; then echo "log of $2"; fi ;;',
      '  rm) touch "$FIXTURE/removed-$3" ;;',
      'esac',
    ])
    executable(root, 'sleep', ['echo WAITING >&2', 'exec /bin/sleep 30'])
    executable(root, 'curl', ['exit 7'])
    executable(root, 'python3', ['echo 40000'])

    const result = await terminateWhileWaiting(script, root, {
      GITHUB_ACTION_PATH: backend,
      IMAGE_REPOSITORY: 'local/fixture',
      IMAGE_TAG: 'sha-1',
    })

    expect(result).toMatchObject({ signalled: true, status: 143 })
    for (const container of containers) expect(result.output).toContain(`log of ${container}`)
  })
})
