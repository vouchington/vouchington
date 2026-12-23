import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse as load } from 'yaml'
import { describe, expect, it, onTestFinished } from 'vitest'

type Step = {
  name?: string
  env?: Record<string, string>
  if?: string
  run?: string
  'timeout-minutes'?: number
  uses?: string
  with?: Record<string, string>
}

type Workflow = {
  jobs: Record<
    'seed-explain' | 'explain-analyze' | 'explain-analyze-gates',
    { steps: Step[]; 'timeout-minutes': number }
  >
}

const ANCHOR_ENV = 'EXPLAIN_SEED_ANCHOR_DATE'
const PROOF_INSTANTS = [
  '2026-10-05T23:59:40Z',
  '2026-10-06T00:01:13Z',
  '2026-10-31T12:00:00Z',
] as const

function proofInstants(): readonly string[] {
  const override = process.env.VOUCH_PROOF_NOW
  if (override === undefined) return PROOF_INSTANTS
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(override)) {
    throw new Error('VOUCH_PROOF_NOW must be a UTC instant')
  }
  return [override]
}

function explainJobs() {
  return (load(readFileSync('.github/workflows/explain-analyze.yml', 'utf8')) as Workflow).jobs
}

describe('explain-analyze native coverage', () => {
  it('downloads seed coverage directly into the merged records before conversion', () => {
    const jobs = explainJobs()
    const upload = jobs['seed-explain'].steps.find(
      step => step.name === 'Upload crawl tier check coverage',
    )
    const gate = jobs['explain-analyze-gates'].steps
    const seedArtifact = (step: Step) => step.with?.name === upload?.with?.name
    const download = gate.findIndex(seedArtifact)
    const merge = gate.findIndex(step => step.run?.includes('merge-shard-captures.mts'))
    const convert = gate.findIndex(step => step.run?.includes('convert-native-coverage.sh'))

    expect(upload?.if).toBe('${{ inputs.publish_coverage }}')
    expect(upload?.with?.name).toMatch(/\S/)
    expect(jobs['explain-analyze'].steps.some(seedArtifact)).toBe(false)
    expect(gate.filter(seedArtifact)).toHaveLength(1)
    expect(merge).toBeGreaterThanOrEqual(0)
    expect(download).toBeGreaterThan(merge)
    expect(download).toBeLessThan(convert)
    expect(gate[download]?.uses).toBe('./.github/actions/download-artifact')
    expect(gate[download]?.if).toBe(
      "${{ inputs.publish_coverage && needs.seed-explain.result == 'success' }}",
    )
    expect(upload?.with?.path).toBe('backend/scripts/explain-analyze/output/pruning-v8/')
    expect(gate[download]?.with?.path).toBe('backend/scripts/explain-analyze/output/pruning-v8')
  })

  it.each([
    ['seed-explain', 'Check native RSS crawl tier snapshot and dispatch'],
    ['explain-analyze', 'Run the EXPLAIN domain group'],
    ['explain-analyze', 'Run the EXPLAIN scale fixture'],
    ['explain-analyze', 'Prove pruning on migrated explicit partitions'],
  ] as const)('gates native coverage in %s / %s on publish_coverage', (job, name) => {
    const step = explainJobs()[job].steps.find(candidate => candidate.name === name)

    expect(step?.env?.NATIVE_V8_COVERAGE_DIR).toBe(
      "${{ inputs.publish_coverage && format('{0}/backend/scripts/explain-analyze/output/pruning-v8', github.workspace) || '' }}",
    )
    expect(step?.run).toMatch(/^bash \.github\/workflows\/with-native-v8-coverage\.sh node /)
  })
})

describe('explain-analyze seed artifact', () => {
  it('passes the resume settings through and keeps the job within 10 minutes', () => {
    const job = explainJobs()['explain-analyze']
    const download = job.steps.find(
      step => step.with?.name === 'explain-seeded-postgres-${{ github.run_id }}',
    )
    const actionPath = './.github/actions/download-artifact'
    const action = load(readFileSync(`${actionPath}/action.yml`, 'utf8')) as {
      runs: { steps: Step[] }
    }
    const script = action.runs.steps.find(
      step => step.run === 'bash "$GITHUB_ACTION_PATH/download-artifact.sh"',
    )

    expect(download?.uses).toBe(actionPath)
    expect(download?.with?.resume).toBe('true')
    expect(download?.with?.['minimum-speed-bytes-per-second']).toBe('1')
    expect(script?.env?.ARTIFACT_RESUME).toBe('${{ inputs.resume }}')
    expect(script?.env?.ARTIFACT_MINIMUM_SPEED_BYTES_PER_SECOND).toBe(
      '${{ inputs.minimum-speed-bytes-per-second }}',
    )
    const stepSeconds = (download?.['timeout-minutes'] ?? 0) * 60
    expect(stepSeconds).toBeGreaterThan(3 * 150 + 15 + 67)
    expect(job['timeout-minutes']).toBeLessThanOrEqual(10)
  })
})

describe('explain-analyze seed anchor day', () => {
  it('exports the UTC day 960 minutes before the job, not the runner zone day', () => {
    const pinStep = explainJobs()['seed-explain'].steps.find(candidate =>
      candidate.run?.includes(`${ANCHOR_ENV}=`),
    )
    const script = `
set -euo pipefail
date() {
  case "$*" in
    "-u -d -960 minutes +%Y-%m-%d") printf '%s\\n' "$VOUCH_UTC_DAY" ;;
    "-d -960 minutes +%Y-%m-%d") printf '%s\\n' "$VOUCH_LOCAL_DAY" ;;
    *) echo "unexpected date call: $*" >&2; return 1 ;;
  esac
}
${pinStep?.run ?? 'exit 1'}
printf '%s\\n' "$VOUCH_UTC_DAY" "$VOUCH_LOCAL_DAY"
`
    for (const instant of proofInstants()) {
      const directory = mkdtempSync(join(tmpdir(), 'explain-anchor-'))
      const githubEnv = join(directory, 'github-env')
      const githubOutput = join(directory, 'github-output')
      const at = new Date(new Date(instant).getTime() - 960 * 60_000)
      const zone = at.getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago'
      const utcDay = at.toISOString().slice(0, 10)
      const localDay = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(at)
      try {
        const result = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
          env: {
            ...process.env,
            GITHUB_ENV: githubEnv,
            GITHUB_OUTPUT: githubOutput,
            VOUCH_UTC_DAY: utcDay,
            VOUCH_LOCAL_DAY: localDay,
          },
          encoding: 'utf8',
        })
        expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' })
        expect(result.stdout.trim().split('\n')).toEqual([utcDay, localDay])
        const exported = readFileSync(githubEnv, 'utf8')
        expect(exported).toBe(`${ANCHOR_ENV}=${utcDay}\n`)
        // Every shard reads the seed job's output, so it must be the same day.
        expect(readFileSync(githubOutput, 'utf8')).toBe(`date=${utcDay}\n`)
        expect(localDay).not.toBe(utcDay)
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }
  })
})

describe('EXPLAIN shard image pull', () => {
  const image = `ghcr.io/example/postgres@sha256:${'a'.repeat(64)}`
  const manifest =
    'https://ghcr.io/v2/vouchington/dependency-pgvector/manifests/sha256-3b65045ea86ae88873222d35d5b5f1d4256d7eddd38acd3b68b4ff4956075a17'
  const token =
    'https://ghcr.io/token?scope=repository%3Avouchington%2Fdependency-valkey%3Apull&service=ghcr.io'

  // The first `failures` pulls print `error` and fail. An error of 'timeout' is `timeout` ending
  // a pull that only printed progress.
  function runPull(error: string, failures: number) {
    const directory = mkdtempSync(join(tmpdir(), 'explain-pull-'))
    onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
    const result = spawnSync(
      'bash',
      [
        '-c',
        `
        sleep() { echo "sleep $1"; }
        timeout() {
          echo "$*" >> "$RUNNER_TEMP/pulls"
          if (( $(wc -l < "$RUNNER_TEMP/pulls") <= FAILURES )); then
            if [[ "$ERROR" == timeout ]]; then
              echo 'Downloading layer' >&2
              return 124
            fi
            echo "$ERROR" >&2
            return 1
          fi
        }
        # Stop at volume creation. No restore should run in this test.
        docker() { [[ "$*" == 'volume create explain-pgdata' ]] && exit 42; exit 43; }
        source .github/workflows/explain-analyze-seeded-data-directory.sh start
      `,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          RUNNER_TEMP: directory,
          PG_IMAGE: image,
          FAILURES: String(failures),
          ERROR: error,
        },
      },
    )
    return {
      status: result.status,
      stdout: result.stdout,
      pulls: readFileSync(join(directory, 'pulls'), 'utf8'),
    }
  }

  it.each([
    'httpReadSeeker: failed open: failed to do request: EOF',
    `failed to do request: Get "${manifest}": EOF`,
    `Error response from daemon: Get "${manifest}": EOF`,
    `Error response from daemon: Get "${token}": EOF`,
    'failed to copy: read tcp 10.1.0.4:40210->185.199.108.154:443: read: connection reset by peer',
    'failed to register layer: unexpected EOF',
    'timeout',
  ])('retries a dropped connection or timeout before volume creation: %s', error => {
    const { status, stdout, pulls } = runPull(error, 2)

    expect(status).toBe(42)
    expect(pulls).toBe(`30 docker pull ${image}\n`.repeat(3))
    expect(stdout).toBe('sleep 5\nsleep 10\n')
  })

  it.each([`failed to do request: Get "${manifest}": EOF`, 'timeout'])(
    'stops after the third attempt: %s',
    error => {
      const { status, pulls } = runPull(error, 3)

      expect(status).toBe(1)
      expect(pulls).toBe(`30 docker pull ${image}\n`.repeat(3))
    },
  )

  it.each([
    'Error response from daemon: manifest unknown',
    `failed to resolve reference "${image}": ${image}: not found`,
    `Error response from daemon: Head "${manifest}": unauthorized`,
    `failed to authorize: failed to fetch anonymous token: unexpected status from GET request to ${token}: 401 Unauthorized`,
    `failed to authorize: failed to fetch anonymous token: unexpected status from GET request to ${token}: 403 Forbidden`,
    'Error response from daemon: error from registry: denied',
    `failed to copy: unexpected commit digest sha256:${'b'.repeat(64)}, expected sha256:${'a'.repeat(64)}: failed precondition`,
  ])('fails on the first attempt: %s', error => {
    const { status, stdout, pulls } = runPull(error, 1)

    expect(status).toBe(1)
    expect(pulls).toBe(`30 docker pull ${image}\n`)
    expect(stdout).toBe('')
  })
})

describe('explain-analyze seed cache', () => {
  it('saves the seeded data directory only from main, and only on a miss', () => {
    const save = explainJobs()['seed-explain'].steps.find(
      step => step.name === 'Save the seeded PostgreSQL cache',
    )

    expect(save?.uses).toMatch(/^actions\/cache\/save@/)
    expect(save?.if).toBe(
      "steps.seed-cache.outputs.cache-hit != 'true' && github.ref == 'refs/heads/main'",
    )
  })
})
