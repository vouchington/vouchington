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
          env: {
            ...process.env,
            GITHUB_EVENT_NAME: 'workflow_dispatch',
            VITEST_STORE_CONTROL: 'true',
            VITEST_DIAGNOSTICS: diagnostics,
          },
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
