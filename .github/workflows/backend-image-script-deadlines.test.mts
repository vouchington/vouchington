import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import {
  backend,
  createFixture,
  environment,
  executable,
  fakeSmokeTools,
  removed,
  removeFixtures,
  smokeEnvironment,
  terminateWhileWaiting,
} from './backend-image-script-deadlines.helpers.mts'

const action = parse(readFileSync(join(backend, 'action.yml'), 'utf8')) as {
  runs: { steps: { id?: string; env?: Record<string, string> }[] }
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
    writeFileSync(join(root, 'sleeps'), '')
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
    const waits = readFileSync(join(root, 'sleeps'), 'utf8').split('\n').filter(Boolean).map(Number)
    return { result, attempts, waits }
  }

  // The archive download resumes, so only the checksums download waits after a stall.
  it.each([
    ['checksums.txt', [5]],
    ['.tar.gz', []],
  ])('retries a stalled %s download in time', (stalled, expectedWaits) => {
    const { result, attempts, waits } = install([
      `if [[ "$1" == *${stalled} ]] && [ ! -e "$FIXTURE/stalled" ]; then`,
      '  touch "$FIXTURE/stalled"; printf 000; exit 28',
      'fi',
    ])

    expect(result).toMatchObject({ status: 0 })
    const retried = attempts.filter(attempt => attempt.url.endsWith(stalled))
    expect(retried).toHaveLength(2)
    expect(waits).toEqual(expectedWaits)
    const waited = waits.reduce((sum, wait) => sum + wait, 0)
    expect(retried[0]!.cap + waited + retried[1]!.cap + healthySeconds).toBeLessThanOrEqual(
      deadline,
    )
  })

  it('continues a partly saved archive on a slow link and verifies it', () => {
    // Every attempt saves half the archive and times out, unless it continues from the saved half.
    const { result, attempts, waits } = install([
      'if [[ "$1" == *.tar.gz ]]; then',
      '  if [ "$resume" = yes ]; then body | tail -n 1 >> "$out"; printf 206; exit 0; fi',
      '  body | head -n 1 > "$out"; printf 200; exit 28',
      'fi',
    ])

    expect(result).toMatchObject({ status: 0 })
    const downloads = attempts.filter(attempt => attempt.url.endsWith('.tar.gz'))
    expect(downloads.map(attempt => attempt.resume)).toEqual(['no', 'yes'])
    expect(waits).toEqual([])
    const transferSeconds = downloads.reduce((sum, attempt) => sum + attempt.cap, 0)
    expect(transferSeconds * slowestHealthyBytesPerSecond).toBeGreaterThanOrEqual(archiveBytes)
  })
})

describe.each([
  ['api-smoke.sh', ['voucha-api-server-', 'voucha-api-postgres-']],
  ['worker-cpu-smoke.sh', ['voucha-worker-cpu-']],
  ['worker-io-smoke.sh', ['voucha-worker-io-']],
  ['deployed-boot-smoke.sh', ['voucha-deployed-boot-']],
])('%s when its deadline terminates it between containers', (script, containers) => {
  afterEach(removeFixtures)

  it('prints the container logs before removing the containers', async () => {
    const root = createFixture()
    fakeSmokeTools(root)
    // The server never gets ready, so the script is terminated while it waits for it.
    executable(root, 'docker', [
      'case "$1" in',
      '  inspect) echo true ;;',
      '  exec) echo t ;;',
      '  logs) if [ ! -e "$FIXTURE/removed-$2" ]; then echo "log of $2"; fi ;;',
      '  rm) for name in "${@:3}"; do touch "$FIXTURE/removed-$name"; done ;;',
      'esac',
    ])
    executable(root, 'sleep', ['echo WAITING >&4', 'exec 4>&- /bin/sleep 30'])
    executable(root, 'curl', ['exit 7'])

    const result = await terminateWhileWaiting(script, smokeEnvironment(root))

    expect(result).toMatchObject({ signalled: true, status: 143 })
    for (const container of containers) expect(result.output).toContain(`log of ${container}`)
  })
})

describe.each([
  ['api-smoke.sh', 'valkey-admin.mts diagnose', ['voucha-api-server-', 'voucha-api-postgres-']],
  ['api-smoke.sh', 'schema-reset.mts', ['voucha-api-postgres-']],
  ['api-smoke.sh', 'migrate.mts', ['voucha-api-postgres-']],
  ['api-smoke.sh', '--eval x', ['voucha-api-server-', 'voucha-api-postgres-']],
  ['worker-cpu-smoke.sh', 'enqueue-heartbeat.mts', ['voucha-worker-cpu-']],
  ['worker-cpu-smoke.sh', 'check-native-addons.mts', ['voucha-worker-cpu-']],
  ['worker-io-smoke.sh', 'enqueue-heartbeat.mts', ['voucha-worker-io-']],
])('%s with a `docker run` of %s', (script, command, servers) => {
  afterEach(removeFixtures)

  it('that ignores SIGTERM still prints the logs and removes the containers', async () => {
    const root = createFixture()
    fakeSmokeTools(root)

    const result = await terminateWhileWaiting(script, smokeEnvironment(root, { HANG: command }))

    expect(result).toMatchObject({ signalled: true, status: 143 })
    const oneOff = readFileSync(join(root, 'hung'), 'utf8').trim()
    expect(oneOff).toMatch(/^voucha-.+-oneoff-\d+$/)
    for (const container of [...servers, oneOff]) {
      expect(result.output).toContain(`log of ${container}`)
      expect(removed(root).some(name => name.startsWith(container))).toBe(true)
    }
  })

  it('that fails passes its exit status on', () => {
    const root = createFixture()
    fakeSmokeTools(root)

    const result = spawnSync('/bin/bash', [join(backend, script)], {
      encoding: 'utf8',
      env: smokeEnvironment(root, { FAIL: command }),
    })

    // The unknown command check reports its own failure when the run exits without rejecting it.
    expect(result.status).toBe(command === '--eval x' ? 1 : 3)
  })
})

describe.each(['api-smoke.sh', 'worker-cpu-smoke.sh', 'worker-io-smoke.sh'])('%s', script => {
  afterEach(removeFixtures)

  it('passes when every step succeeds', () => {
    const root = createFixture()
    fakeSmokeTools(root)

    const result = spawnSync('/bin/bash', [join(backend, script)], {
      encoding: 'utf8',
      env: smokeEnvironment(root),
    })

    expect(result).toMatchObject({ status: 0 })
    expect(result.stdout).toContain('smoke test passed')
    expect(result.stdout).not.toContain('terminated before finishing')
  })
})

describe('worker-cpu startup logs', () => {
  afterEach(removeFixtures)

  const scheduledFailure = [
    'job failed: reconcileStripeMembershipCatalog {',
    '  queue: "memberships",',
    '} (17ms) Error',
    '  errors[0]: Error: connect ECONNREFUSED ::1:5432',
    '  errors[1]: Error: connect ECONNREFUSED 127.0.0.1:5432',
  ].join('\n')

  function boot(log: string) {
    const root = createFixture()
    fakeSmokeTools(root)
    return spawnSync('/bin/bash', [join(backend, 'worker-cpu-smoke.sh')], {
      encoding: 'utf8',
      env: smokeEnvironment(root, { WORKER_STARTUP_LOG: log }),
    })
  }

  it('still checks the heartbeat when the Stripe job reaches the absent database before readiness', () => {
    const result = boot(scheduledFailure)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('Heartbeat job completed')
  })

  it('tolerates consecutive Stripe job failures before readiness', () => {
    const result = boot(`${scheduledFailure}\n${scheduledFailure}`)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('Heartbeat job completed')
  })

  it.each([
    'Error: Cannot find module foo',
    'Error: connect ECONNREFUSED 127.0.0.1:6379',
    '  errors[0]: Error: connect ECONNREFUSED ::1:5432',
  ])('reports startup failure alongside a scheduled job failure: %s', message => {
    const result = boot(
      `${scheduledFailure}\n{"message":"Worker job completed","job_name":"refreshGooglePlayOidcTrust"}\n${message}`,
    )
    expect(result.status).toBe(1)
    expect(result.stdout).toContain(message)
  })
})
