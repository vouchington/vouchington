import { workflowStepScript } from '../../ci/workflow-step-script.mts'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'
import { formatFileProgress } from '@vouchington/vitest/diagnostics'

const workflow = load(readFileSync('.github/workflows/tests-backend-unit.yml', 'utf8')) as {
  jobs?: Record<
    string,
    { steps?: Array<{ name?: string; run?: string; with?: { path?: string } }> }
  >
}

describe('backend-unit sampler opt-in', () => {
  it('starts samplers only for diagnostics=1 without changing the test command status', () => {
    const runScript = workflow.jobs?.['backend-tests']?.steps?.find(
      step => step.name === 'Run backend tests',
    )?.run
    const samplerBlock = /if \[ "\$VITEST_DIAGNOSTICS" = 1 \]; then\n[\s\S]*?\nfi/u.exec(
      workflowStepScript(runScript),
    )?.[0]
    expect(samplerBlock).toBeDefined()
    const script = `start_sampler() { printf '%s\\n' "$1"; }\n${samplerBlock}\nexit 17`
    const env = { ...process.env }
    delete env.VITEST_DIAGNOSTICS

    for (const value of [undefined, '0', '1']) {
      const result = spawnSync('bash', ['-c', script], {
        encoding: 'utf8',
        env: value === undefined ? env : { ...env, VITEST_DIAGNOSTICS: value },
      })
      expect(result.status).toBe(17)
      expect(result.stderr).toBe('')
      expect(result.stdout.trim().split('\n').filter(Boolean)).toEqual(
        value === '1'
          ? ['sample_runner_resources', 'sample_postgres_waits', 'sample_runner_pressure']
          : [],
      )
    }
  })
})

describe('backend-unit console filter', () => {
  const profileLine = '[pg-request-profile] route=GET /x queries=1 serialDepth=1 repeats=none'
  const workerLine = '{"kind":"pg-worker-profile","profile":{}}'
  const failure = ' FAIL  backend/x.test.mts > fails'
  const runScript = workflowStepScript(
    workflow.jobs?.['backend-tests']?.steps?.find(step => step.name === 'Run backend tests')?.run,
  )
  const pipeline = runScript.slice(
    runScript.indexOf('console_filter() {'),
    runScript.indexOf('| console_filter || vitest_status=$?') +
      '| console_filter || vitest_status=$?'.length,
  )
  const script = `set -e -o pipefail
node() { printf '3\\n'; }
pnpm() { printf '%s\\n' '${profileLine}' '${failure}' '${workerLine}'; return 3; }
${pipeline}\nexit "$vitest_status"`

  it('keeps profile lines in the collector file, off the console, and preserves the exit status', () => {
    for (const diagnostics of ['0', '1']) {
      const dir = mkdtempSync(path.join(tmpdir(), 'console-filter-'))
      try {
        const result = spawnSync('bash', ['-c', script], {
          cwd: dir,
          encoding: 'utf8',
          env: { ...process.env, VITEST_DIAGNOSTICS: diagnostics },
        })
        expect(result.status).toBe(3)
        expect(result.stderr).toBe('')
        expect(readFileSync(path.join(dir, 'backend-unit-output.log'), 'utf8')).toBe(
          `${profileLine}\n${failure}\n${workerLine}\n`,
        )
        expect(result.stdout).toBe(
          diagnostics === '1' ? `${profileLine}\n${failure}\n${workerLine}\n` : `${failure}\n`,
        )
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })
})

describe('backend-unit deadline dump', () => {
  type Step = {
    name?: string
    'timeout-minutes'?: number
    env?: Record<string, string>
    if?: string
  }
  const steps = (workflow.jobs?.['backend-tests']?.steps ?? []) as Step[]

  it('names the unfinished file and the largest processes when the deadline fires', () => {
    const runScript = steps.find(candidate => candidate.name === 'Run backend tests') as
      | { run?: string }
      | undefined
    const definitions = workflowStepScript(runScript?.run).split('trap stop_samplers EXIT')[0]
    const dir = mkdtempSync(path.join(tmpdir(), 'deadline-'))
    const progress = path.join(dir, 'progress.log')
    writeFileSync(
      progress,
      formatFileProgress(
        'start',
        'backend/hung.test.mts',
        undefined,
        undefined,
        '[backend-unit-file]',
      ),
    )
    const script = `${definitions}\nstart_deadline_dump\nwait`

    const fired = spawnSync('bash', ['-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        VITEST_FILE_PROGRESS_FILE: progress,
        DEADLINE_DUMP_AFTER_SECONDS: '0',
      },
    })
    expect(fired.stdout).toContain('[backend-unit-deadline] unfinished backend/hung.test.mts')
    expect(fired.stdout).toContain('[backend-unit-deadline] ps ')

    const early = spawnSync(
      'bash',
      ['-c', `${definitions}\nstart_deadline_dump\nstop_samplers; wait`],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          VITEST_FILE_PROGRESS_FILE: progress,
          DEADLINE_DUMP_AFTER_SECONDS: '600',
        },
      },
    )
    expect(early.stdout).toBe('')
  })

  it('reaps the deadline sleep if interrupted before its PID is recorded', () => {
    const runScript = steps.find(candidate => candidate.name === 'Run backend tests') as
      | { run?: string }
      | undefined
    const definitions = workflowStepScript(runScript?.run).split('trap stop_samplers EXIT')[0]
    const racePoint = 'sleep "$DEADLINE_DUMP_AFTER_SECONDS" &\n    sleep_pid=$!'
    expect(definitions).toContain(racePoint)
    const interrupted = definitions.replace(
      racePoint,
      'sleep "$DEADLINE_DUMP_AFTER_SECONDS" &\n    printf "%s\\n" "$!" > "$SLEEP_PID_FILE"\n    sh -c \'kill -TERM "$PPID"\'\n    sleep_pid=$!',
    )
    const dir = mkdtempSync(path.join(tmpdir(), 'deadline-race-'))
    const sleepPidFile = path.join(dir, 'sleep.pid')
    try {
      const result = spawnSync(
        'bash',
        [
          '-c',
          `${interrupted}\nstart_deadline_dump\nwait\nif kill -0 "$(cat "$SLEEP_PID_FILE")" 2>/dev/null; then exit 1; fi`,
        ],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            DEADLINE_DUMP_AFTER_SECONDS: '600',
            SLEEP_PID_FILE: sleepPidFile,
            VITEST_FILE_PROGRESS_FILE: path.join(dir, 'progress.log'),
          },
        },
      )
      expect(result.status).toBe(0)
      expect(result.stdout).toBe('')
      expect(result.stderr).toBe('')
      const sleepPid = Number(readFileSync(sleepPidFile, 'utf8').trim())
      expect(Number.isSafeInteger(sleepPid)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('manual platform budget trial', () => {
  const step = workflow.jobs?.['backend-tests']?.steps?.find(
    candidate => candidate.name === 'Run backend tests',
  )
  const script = workflowStepScript(step?.run)

  it('preserves per-file evidence when a failed batch cannot be merged', () => {
    const upload = workflow.jobs?.['backend-tests']?.steps?.find(
      candidate => candidate.name === 'Upload isolated Bun budget trial evidence',
    )
    expect(upload).toMatchObject({
      if: "${{ !cancelled() && github.event_name == 'workflow_dispatch' && inputs.bun_budget_trial }}",
    })
    expect(upload?.with?.path?.split('\n')).toEqual(
      expect.arrayContaining([
        'coverage-bun/backend-platform-stats-cache/*/report.junit.xml',
        'coverage-bun/backend-platform-stats-cache/*/lcov.info',
      ]),
    )
  })

  it('keeps the trial off reusable workflows and out of main timing history', () => {
    const { on, jobs } = load(readFileSync('.github/workflows/tests-backend-unit.yml', 'utf8'))
    expect(on.workflow_dispatch.inputs.bun_budget_trial).toMatchObject({
      type: 'boolean',
      default: false,
    })
    expect(on.workflow_call.inputs).not.toHaveProperty('bun_budget_trial')
    expect(jobs['backend-unit-timings'].if).toContain('!inputs.bun_budget_trial')
    expect(step).toMatchObject({
      env: {
        BUN_BUDGET_TRIAL:
          "${{ github.event_name == 'workflow_dispatch' && inputs.bun_budget_trial }}",
      },
    })
  })

  it.each([
    ['success', 0],
    ['nonzero', 7],
    ['skip', 1],
    ['empty', 1],
    ['missing', 1],
    ['duplicate', 1],
    ['no coverage', 1],
    ['pull request', 1],
  ] as const)('checks reports and preserves the exit code for %s', (mode, status) => {
    const directory = mkdtempSync(path.join(tmpdir(), 'budget-trial-'))
    try {
      const result = spawnSync(
        'bash',
        [
          '-c',
          `
        node() {
          case "$1" in
            --input-type=module) echo 3 ;;
            test-helpers/bun-test/platform-stats.mts)
              if [ "$2" = --list ]; then printf 'one.test.mts\\ntwo.test.mts\\n'; return; fi
              [ "$*" = "test-helpers/bun-test/platform-stats.mts --batch coverage-bun/backend-platform-stats-cache --workers 1 --coverage" ] || return 2
              for file in one.test.mts two.test.mts; do
                mkdir -p "$3/$file"
                [ "$MODE" != missing ] || continue
                name=$file
                skipped=0
                tests=1
                [ "$MODE" != duplicate ] || name=one.test.mts
                [ "$MODE" != skip ] || skipped=1
                [ "$MODE" != empty ] || tests=0
                printf '<testsuites><testsuite file="%s" tests="%s" skipped="%s" time="2"/></testsuites>' "$name" "$tests" "$skipped" > "$3/$file/report.junit.xml"
                [ "$MODE" = "no coverage" ] || printf 'SF:%s\\nend_of_record' "$file" > "$3/$file/lcov.info"
              done
              if [ "$MODE" = nonzero ]; then return 7; fi ;;
            *) echo "profile $*" ;;
          esac
        }
        psql() { echo "posts_after_2200|0"; }
        pnpm() { echo "unexpected Vitest"; return 1; }
        bun() { echo "unexpected ordinary shard"; return 1; }
        ${script}
      `,
        ],
        {
          cwd: directory,
          encoding: 'utf8',
          env: {
            ...process.env,
            MODE: mode,
            GITHUB_EVENT_NAME: mode === 'pull request' ? 'pull_request' : 'workflow_dispatch',
            BUN_BUDGET_TRIAL: 'true',
            CI_SHARD: '1/1',
            CI_BUDGET_SHARD: '1',
            CI_SHARD_FILES: '',
            GITHUB_WORKSPACE: process.cwd(),
            VITEST_DIAGNOSTICS: '0',
            VITEST_COVERAGE_ENABLED: 'false',
            VITEST_JUNIT_OUTPUT_FILE: 'report.xml',
            VITEST_TIMINGS_REPORT_FILE: 'timings.json',
            DEADLINE_DUMP_AFTER_SECONDS: '420',
          },
        },
      )
      expect(result.status).toBe(status)
      expect(result.stdout).not.toContain('unexpected')
      expect(result.stdout).toContain('Backend leak check passed')
      expect(result.stdout.includes('profile ')).toBe(status === 0)
      if (status) return
      expect(readFileSync(path.join(directory, 'report.xml'), 'utf8')).toContain('tests="2"')
      expect(
        JSON.parse(readFileSync(path.join(directory, 'timings.json'), 'utf8')).modules,
      ).toHaveLength(2)
      expect(readFileSync(path.join(directory, 'coverage/lcov.info'), 'utf8')).toBe(
        'SF:one.test.mts\nend_of_record\nSF:two.test.mts\nend_of_record\n',
      )
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
