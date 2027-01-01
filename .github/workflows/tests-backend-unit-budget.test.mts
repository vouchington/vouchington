import { workflowStepScript } from '../../ci/workflow-step-script.mts'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'

const workflow = load(readFileSync('.github/workflows/tests-backend-unit.yml', 'utf8')) as {
  jobs?: Record<
    string,
    {
      services?: Record<string, unknown>
      steps?: Array<{ name?: string; run?: string; with?: { path?: string } }>
    }
  >
}

describe('reserved platform budget shard', () => {
  const step = workflow.jobs?.['backend-tests']?.steps?.find(
    candidate => candidate.name === 'Run backend tests',
  )
  const script = workflowStepScript(step?.run)

  // Without either half the batch falls back to `docker create` and still passes (#11184).
  it('points the batch at the port of its job cache service', () => {
    expect(workflow.jobs?.['backend-tests']?.services?.['platform-stats-valkey']).toMatchObject({
      ports: [6379],
    })
    expect(step).toMatchObject({
      env: {
        PLATFORM_STATS_VALKEY_URL:
          "${{ job.services.platform-stats-valkey.ports['6379'] && format('redis://127.0.0.1:{0}', job.services.platform-stats-valkey.ports['6379']) || '' }}",
      },
    })
  })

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
    ['reserved with coverage', 0],
    ['reserved partial', 1],
    ['reserved truncated', 1],
    ['reserved without coverage', 0],
    ['reserved with ordinary files', 1],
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
            test-helpers/bun-test/platform-stats.mts)
              if [ "$2" = --list ]; then printf 'one.test.mts\\ntwo.test.mts\\n'; return; fi
              args='test-helpers/bun-test/platform-stats.mts --batch coverage-bun/backend-platform-stats-cache --workers 1'
              if [ "$MODE" != "reserved without coverage" ]; then args="$args --coverage"; fi
              [ "$*" = "$args" ] || return 2
              for file in one.test.mts two.test.mts; do
                mkdir -p "$3/$file"
                [ "$MODE" != missing ] || continue
                if [ "$MODE" = "reserved partial" ] && [ "$file" = two.test.mts ]; then return 1; fi
                if [ "$MODE" = "reserved truncated" ] && [ "$file" = two.test.mts ]; then
                  printf '<testsuites>' > "$3/$file/report.junit.xml"
                  return 1
                fi
                name=$file
                skipped=0
                tests=1
                [ "$MODE" != duplicate ] || name=one.test.mts
                [ "$MODE" != skip ] || skipped=1
                [ "$MODE" != empty ] || tests=0
                printf '<testsuites><testsuite file="%s" tests="%s" skipped="%s" time="2"/></testsuites>' "$name" "$tests" "$skipped" > "$3/$file/report.junit.xml"
                if [ "$MODE" != "no coverage" ] && [ "$6" = --coverage ]; then
                  printf 'SF:%s\\nend_of_record' "$file" > "$3/$file/lcov.info"
                fi
              done
              if [ "$MODE" = nonzero ]; then return 7; fi ;;
            *) echo "profile $*" ;;
          esac
        }
        psql() { echo "posts_after_2200|0"; }
        pnpm() { echo "unexpected Vitest"; return 1; }
        bun() {
          if [ "$2" = --eval ]; then echo 3; return; fi
          if [ "$1" = --no-env-file ] && [ "$2" = test-helpers/bun-test/platform-stats.mts ]; then shift; node "$@"; return; fi
          echo "unexpected ordinary shard"
          return 1
        }
        ${script}
      `,
        ],
        {
          cwd: directory,
          encoding: 'utf8',
          env: {
            ...process.env,
            MODE: mode,
            GITHUB_EVENT_NAME:
              mode === 'pull request' || mode.startsWith('reserved')
                ? 'pull_request'
                : 'workflow_dispatch',
            BUN_BUDGET_TRIAL: String(!mode.startsWith('reserved')),
            CI_SHARD: mode.startsWith('reserved') ? '1/3' : '1/1',
            CI_BUDGET_SHARD: '1',
            CI_SHARD_FILES: mode === 'reserved with ordinary files' ? 'ordinary.test.mts' : '',
            GITHUB_WORKSPACE: process.cwd(),
            VITEST_DIAGNOSTICS: '0',
            VITEST_COVERAGE_ENABLED: String(
              mode === 'reserved with coverage' ||
                mode === 'reserved partial' ||
                mode === 'reserved truncated',
            ),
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
      if (status && mode !== 'reserved partial' && mode !== 'reserved truncated') return
      const xml = readFileSync(path.join(directory, 'report.xml'), 'utf8')
      expect(xml).toContain('file="one.test.mts"')
      expect(xml.includes('file="two.test.mts"')).toBe(status === 0)
      expect(existsSync(path.join(directory, 'timings.json'))).toBe(status === 0)
      if (status) return
      expect(xml).toContain('tests="2"')
      expect(
        JSON.parse(readFileSync(path.join(directory, 'timings.json'), 'utf8')).modules,
      ).toHaveLength(2)
      const coverage = path.join(directory, 'coverage/lcov.info')
      expect(existsSync(coverage) ? readFileSync(coverage, 'utf8') : undefined).toBe(
        mode === 'reserved without coverage'
          ? undefined
          : 'SF:one.test.mts\nend_of_record\nSF:two.test.mts\nend_of_record\n',
      )
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
