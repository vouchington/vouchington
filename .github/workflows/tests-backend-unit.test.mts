import { workflowStepScript } from '../../ci/workflow-step-script.mts'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'
import { projectsForVitestGroup } from '../../ci/run-vitest-project-group.mts'
import { backendCredentialedProjectNames } from '../../test-helpers/vitest-config/backend-credentialed-project-info.mts'
const workflow = readFileSync('.github/workflows/tests-backend-unit.yml', 'utf8')
const stepsWorkflow = load(workflow) as {
  jobs?: Record<
    string,
    {
      steps?: Array<{
        env?: Record<string, string>
        if?: string
        name?: string
        run?: string
        uses?: string
        with?: Record<string, string | number | boolean>
      }>
    }
  >
}
const runBackendTestsScript = workflowStepScript(
  stepsWorkflow.jobs?.['backend-tests']?.steps?.find(step => step.name === 'Run backend tests')
    ?.run,
)
const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
  scripts: Record<string, string>
}
function jobSection(jobName: string): string {
  const start = workflow.indexOf(`\n  ${jobName}:`)
  expect(start).toBeGreaterThanOrEqual(0)
  const rest = workflow.slice(start + 1)
  const next = rest.search(/\n {2}[a-z][a-z0-9-]*:\n/)
  return next === -1 ? rest : rest.slice(0, next)
}
describe('backend uncredentialed Docker test workflow', () => {
  it('gives every credentialed project its own script and keeps it out of the core groups', () => {
    expect(backendCredentialedProjectNames.length).toBeGreaterThan(0)
    for (const project of backendCredentialedProjectNames) {
      expect(projectsForVitestGroup('backend-core')).not.toContain(project)
      expect(projectsForVitestGroup('backend-default')).not.toContain(project)
      expect(packageJson.scripts[`test:${project.replace('backend-', 'backend:')}`]).toBe(
        `node ci/run-vitest-project-group.mts ${project}`,
      )
      expect(workflow).not.toContain(`--project ${project}`)
    }
  })

  it('preserves Vitest failures through the tee pipeline before collecting shard hits', () => {
    const script = runBackendTestsScript ?? ''
    const vitestPipeline = '2>&1 | tee backend-unit-output.log'

    expect(script.startsWith('#!/usr/bin/env bash\nset -o pipefail\n')).toBe(true)
    expect(script).toContain(vitestPipeline)
    expect(script.indexOf(' --collect \\')).toBeGreaterThan(script.indexOf(vitestPipeline))
  })

  it.each([
    ['posts_after_2200|0\nopen_legal_holds|0', 0, 'Backend leak check passed'],
    ['posts_after_2200|1\nopen_legal_holds|0', 1, 'posts_after_2200=1'],
    ['posts_after_2200|0\nopen_legal_holds|1', 1, 'open_legal_holds=1'],
  ])('sets the shard exit status for leak report %j', (rows, status, message) => {
    const directory = mkdtempSync(join(tmpdir(), 'backend-leak-check-'))
    try {
      const gate = runBackendTestsScript.slice(
        runBackendTestsScript.indexOf('check_database_leaks() {'),
      )
      const result = spawnSync(
        'bash',
        [
          '-c',
          `
          psql() { printf '%s\\n' "$LEAK_CHECK_ROWS"; }
          node() { return 0; }
          : > backend-unit-output.log
          vitest_status=0
          ${gate}
        `,
        ],
        { cwd: directory, encoding: 'utf8', env: { ...process.env, LEAK_CHECK_ROWS: rows } },
      )
      expect(result.status).toBe(status)
      expect(result.stdout).toContain(message)
      expect(result.stderr).toBe('')
    } finally {
      rmSync(directory, { force: true, recursive: true })
    }
  })

  const queue = 'backend/worker.real-glide.mock.test.mts'
  const ordinary = 'backend/services/ordinary.test.mts'
  const analytics = 'backend/services/jwt-session/flows.test.mts'
  const initializer = 'backend/data-stores/psql/migrate.mock.test.mts'
  const mock = 'backend/queues/item.mock.test.mts'
  it.each([
    [queue, 1, false],
    [`${queue} ${ordinary}`, 2, false],
    [`${queue} ${ordinary}`, 1, true],
    [`${queue} ${analytics} ${mock} ${initializer}`, 4, false],
    [`${queue} ${analytics} ${mock} ${initializer} ${ordinary}`, 5, false],
  ] as const)(
    'reports the selected queue shard %s with %i tests, missing Bun report %s',
    (files, count, missing) => {
      const directory = mkdtempSync(join(tmpdir(), 'queue-shard-'))
      try {
        const result = spawnSync(
          'bash',
          [
            '-c',
            `
        # A native-only run must replace any coverage left from a previous invocation.
        mkdir coverage
        printf 'SF:stale\nend_of_record\n' > coverage/lcov.info
        node() {
          case "$1" in
            --input-type=module) echo 3 ;;
            */backend-bun.mts) echo planning >> plans; command node "$@" ;;
            *) echo "profile $*" ;;
          esac
        }
        psql() { echo "posts_after_2200|0"; }
        pnpm() {
          printf '%s' '<testsuites><testsuite name="vitest" tests="1" time="1"/></testsuites>' > report.xml
          printf '%s' '{"modules":[{"moduleId":"vitest","milliseconds":1000}]}' > timings.json
          printf 'SF:vitest\nend_of_record' > coverage/lcov.info
        }
        bun() {
          echo "native $*"
          if [ "$MISSING" = true ]; then return 1; fi
          printf '<testsuites><testsuite file="%s" tests="1" time="2"><testsuite time="1"/></testsuite></testsuites>' "$8" > "$5"
          mkdir -p "$7"
          printf 'SF:%s\nend_of_record' "$3" > "$7/lcov.info"
        }
        ${runBackendTestsScript}
      `,
          ],
          {
            cwd: directory,
            encoding: 'utf8',
            env: {
              ...process.env,
              CI_SHARD: '1/1',
              CI_BUDGET_SHARD: '0',
              CI_SHARD_FILES: files,
              GITHUB_WORKSPACE: process.cwd(),
              VITEST_DIAGNOSTICS: '0',
              VITEST_JUNIT_OUTPUT_FILE: 'report.xml',
              VITEST_TIMINGS_REPORT_FILE: 'timings.json',
              VITEST_COVERAGE_ENABLED: 'true',
              DEADLINE_DUMP_AFTER_SECONDS: '420',
              MISSING: String(missing),
            },
          },
        )
        expect(result.status).toBe(missing ? 1 : 0)
        expect(readFileSync(join(directory, 'plans'), 'utf8')).toBe('planning\n')
        expect(result.stdout).toContain(
          `--coverage-dir coverage-bun/backend-real-glide-mq ${queue}\n`,
        )
        expect(result.stdout).toContain('Backend leak check passed')
        const report = readFileSync(join(directory, 'report.xml'), 'utf8')
        expect(report).toContain(missing ? 'name="vitest"' : `<testsuites tests="${count}"`)
        expect(result.stdout).toContain(
          missing ? 'Missing backend-real-glide-mq Bun JUnit report' : '--collect 1/1',
        )
        if (missing) return
        const data = JSON.parse(readFileSync(join(directory, 'timings.json'), 'utf8'))
        expect(data.modules).toHaveLength(count)
        const native = count >= 4 ? [queue, analytics, mock, initializer] : [queue]
        expect(data.modules.slice(-native.length)).toEqual(
          native.map(file => ({ moduleId: join(directory, file), milliseconds: 2000 })),
        )
        const coverage = readFileSync(join(directory, 'coverage/lcov.info'), 'utf8')
        const projects =
          count >= 4
            ? [
                'backend-real-glide-mq',
                'backend/analytics-integration',
                'backend-mocks',
                'backend-migration-initializers',
              ]
            : ['backend-real-glide-mq']
        const reports = files.includes(ordinary) ? ['vitest', ...projects] : projects
        expect(coverage).toBe(reports.map(project => `SF:${project}\nend_of_record\n`).join(''))
      } finally {
        rmSync(directory, { force: true, recursive: true })
      }
    },
  )

  // Runs the real step script in an empty directory against a stub `pnpm` that records its argv.
  // The script's later steps (workers lookup, hit collection) fail there, which does not matter.
  function vitestArgs(env: {
    CI_SHARD: string
    CI_SHARD_FILES?: string
    CI_BUDGET_SHARD?: string
  }): string[] {
    const directory = mkdtempSync(join(tmpdir(), 'run-backend-tests-'))
    const argsPath = join(directory, 'pnpm-args')
    const pnpmStubPath = join(directory, 'pnpm')
    writeFileSync(pnpmStubPath, `#!/usr/bin/env bash\nprintf '%s\\0' "$@" > "${argsPath}"\n`)
    chmodSync(pnpmStubPath, 0o755)
    spawnSync('bash', ['-c', runBackendTestsScript ?? ''], {
      cwd: directory,
      encoding: 'utf8',
      env: {
        ...process.env,
        CI_SHARD_FILES: '',
        CI_BUDGET_SHARD: '0',
        ...env,
        GITHUB_WORKSPACE: process.cwd(),
        VITEST_DIAGNOSTICS: '0',
        DEADLINE_DUMP_AFTER_SECONDS: '420',
        PATH: `${directory}:${process.env['PATH'] ?? ''}`,
      },
    })
    const raw = existsSync(argsPath) ? readFileSync(argsPath, 'utf8') : ''
    rmSync(directory, { force: true, recursive: true })
    return raw.split('\0').filter(argument => argument.length > 0)
  }

  it('runs only the assigned test files, without --shard, when the shard has a file list', () => {
    const args = vitestArgs({
      CI_SHARD: '2/9',
      CI_SHARD_FILES: 'backend/api/a.test.mts backend/services/b/c.test.mts',
    })
    expect(args.slice(-2)).toEqual(['backend/api/a.test.mts', 'backend/services/b/c.test.mts'])
    expect(args).not.toContain('--shard')
  })

  it('falls back to --shard i/n when the file list is empty', () => {
    const args = vitestArgs({ CI_SHARD: '3/9', CI_SHARD_FILES: '' })
    expect(args.slice(-2)).toEqual(['--shard', '3/9'])
  })

  const projects = (args: string[]) => args.filter((_, i) => args[i - 1] === '--project')

  it('runs only the whole statement budget project on the reserved shard', () => {
    const args = vitestArgs({ CI_SHARD: '1/3', CI_BUDGET_SHARD: '1' })
    expect(projects(args)).toEqual(['backend-platform-stats-cache'])
    expect(args).not.toContain('--shard')
    expect(args.at(-1)).toBe('backend-platform-stats-cache')
  })

  it.each(['0', '1'])(
    'keeps the statement budget project off shards it is not reserved on (reserved: %s)',
    reserved => {
      const args = vitestArgs({ CI_SHARD: '2/3', CI_BUDGET_SHARD: reserved })
      expect(projects(args)).not.toContain('backend-platform-stats-cache')
      expect(projects(args)).toContain('backend-data-stores')
    },
  )

  it('splits the fallback --shard between the shards that are not reserved', () => {
    for (const [shard, expected] of [
      ['2/3', '1/2'],
      ['3/3', '2/2'],
    ] as const) {
      const args = vitestArgs({ CI_SHARD: shard, CI_BUDGET_SHARD: '1' })
      expect(args.slice(-2)).toEqual(['--shard', expected])
    }
  })

  it('keeps default backend shards free of external credentials', () => {
    const backendJob = jobSection('backend-tests')

    expect(workflow).not.toContain('id-token: write')
    expect(backendJob).not.toContain('Configure AWS credentials')
    expect(backendJob).not.toContain('OPENAI_API_KEY')
  })

  it('uploads each shard JUnit report for per-file timing even when the shard fails', () => {
    const steps = stepsWorkflow.jobs?.['backend-tests']?.steps ?? []
    const runIndex = steps.findIndex(step => step.name === 'Run backend tests')
    const upload = steps.find(step => step.name?.endsWith('JUnit report'))

    expect(runIndex).toBeGreaterThanOrEqual(0)
    expect(upload?.if).toBe('${{ !cancelled() }}')
    expect(upload?.with?.path).toBe(steps[runIndex]?.env?.['VITEST_JUNIT_OUTPUT_FILE'])
  })

  it('uses no Actions cache; shard timings travel as an artifact', () => {
    // A remote Vite cache round-trip once consumed a job's entire timeout budget, and the
    // repository cache evicts the timings entry (#7325). Timings are the `backend-unit-timings` artifact.
    const caches = Object.values(stepsWorkflow.jobs ?? {}).flatMap(job =>
      (job.steps ?? []).filter(step => step.uses?.startsWith('actions/cache')),
    )
    expect(caches).toEqual([])
    expect(workflow).toContain('name: backend-unit-timings\n')
    expect(workflow).not.toContain('.cache/vite/vitest')
  })
})
