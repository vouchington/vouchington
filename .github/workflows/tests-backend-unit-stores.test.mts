import { workflowStepScript } from '../../ci/workflow-step-script.mts'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempDisposableSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'

const workflow = readFileSync('.github/workflows/tests-backend-unit.yml', 'utf8')
const { on, jobs } = load(workflow)
const steps = jobs['backend-tests'].steps
const runBackendTestsScript = workflowStepScript(
  steps.find((step: { name: string }) => step.name === 'Run backend tests').run,
)
const ordinary = 'backend/services/ordinary.test.mts'

function runTrial(directory: string, mode: string) {
  const selected = mode === 'selected' || mode === 'empty'
  const events: Record<string, string> = {
    selected: 'pull_request',
    empty: 'pull_request',
    push: 'push',
    fallback: 'push',
    merge: 'merge_group',
    unauthorized: 'merge_group',
  }
  const result = spawnSync(
    'bash',
    [
      '-c',
      `
        if [[ $MODE == fallback ]]; then
          mkdir -p backend/services
          touch "$FIRST" "$SECOND"
        fi
        node() {
          case "$1" in
            */data-stores.mts) return 9 ;;
            *) echo "profile $*" ;;
          esac
        }
        bun() {
          [[ "$1" == --no-env-file ]] || return 9
          shift
          case "$1" in
            --eval) echo 3 ;;
            */backend-bun.mts) command bun --no-env-file "$@" ;;
            */data-stores.mts)
              [[ "$2" == --shared && "$7" == "$FIRST" && "$8" == "$SECOND" && "$#" == 8 ]] || return 9
              for i in 1 2; do
                file=$FIRST
                skipped=0
                if [[ $i == 2 ]]; then
                  if [[ $MODE == missing ]]; then break; fi
                  if [[ $MODE != duplicate ]]; then file=$SECOND; fi
                  if [[ $MODE == skipped ]]; then skipped=1; fi
                fi
                mkdir -p "$6/$i"
                printf '<testsuites><testsuite file="%s" tests="1" skipped="%s" time="1"/></testsuites>' "$file" "$skipped" > "$6/$i/junit.xml"
                if [[ $VITEST_COVERAGE_ENABLED == true ]]; then
                  printf 'SF:%s\\nend_of_record' "$file" > "$6/$i/lcov.info"
                fi
              done ;;
            *) return 9 ;;
          esac
        }
        psql() { echo "open_legal_holds|0"; }
        pnpm() { return 9; }
        ${runBackendTestsScript}
      `,
    ],
    {
      cwd: directory,
      encoding: 'utf8',
      env: {
        ...process.env,
        MODE: mode,
        FIRST: ordinary,
        SECOND: 'backend/services/second.test.mts',
        CI_SHARD: '1/1',
        CI_BUDGET_SHARD: '0',
        CI_SHARD_FILES:
          mode === 'empty' || mode === 'fallback'
            ? ''
            : `${ordinary} backend/services/second.test.mts`,
        CI_EXPECT_SHARD_FILES: String(mode !== 'fallback'),
        GITHUB_WORKSPACE: process.cwd(),
        GITHUB_EVENT_NAME: events[mode] ?? 'workflow_dispatch',
        BUN_STORE_TRIAL: String(['ok', 'push', 'conflict'].includes(mode)),
        VITEST_STORE_CONTROL: String(['unauthorized', 'conflict'].includes(mode)),
        VITEST_COVERAGE_ENABLED: String(selected),
        VITEST_DIAGNOSTICS: '0',
        VITEST_JUNIT_OUTPUT_FILE: 'report.xml',
        VITEST_TIMINGS_REPORT_FILE: 'timings.json',
        DEADLINE_DUMP_AFTER_SECONDS: '420',
      },
    },
  )
  expect(result.stdout).toContain('Backend leak check passed')
  expect(result.stdout.includes('Missing backend files for planned shard')).toBe(mode === 'empty')
  return result.status
}
describe('shared Bun data-store trial', () => {
  it('keeps the store trial manual and out of the main timing history', () => {
    expect(on.workflow_dispatch.inputs.bun_store_trial).toMatchObject({
      type: 'boolean',
      default: false,
    })
    expect(on.workflow_call.inputs).not.toHaveProperty('bun_store_trial')
    expect(jobs['backend-unit-timings'].if).toContain('!inputs.bun_store_trial')
    expect(
      jobs['backend-tests'].steps.find((step: { name: string }) =>
        step.name?.endsWith('timings report'),
      ).if,
    ).toContain('!inputs.bun_store_trial')
  })
  it('keeps the Vitest control manual and emits zero-line records only for Bun coverage', () => {
    expect(on.workflow_dispatch.inputs.vitest_store_control).toMatchObject({
      type: 'boolean',
      default: false,
    })
    expect(on.workflow_call.inputs).not.toHaveProperty('vitest_store_control')
    const run = steps.find((step: { name: string }) => step.name === 'Run backend tests')
    expect(run.env.VITEST_STORE_CONTROL).toContain(
      "github.event_name == 'workflow_dispatch' && inputs.vitest_store_control",
    )
    expect(jobs['backend-unit-timings'].if).toContain('!inputs.vitest_store_control')
    const empty = steps.find(
      (step: { run?: string }) => step.run === 'node ci/bun-store-empty-coverage.mts',
    )
    expect(empty.if).toContain(
      'matrix.shard == 1 && !inputs.vitest_store_control && (inputs.publish_coverage || inputs.bun_store_trial)',
    )
  })
  it.each(['ok', 'selected'])('merges both assigned store batches with coverage (%s)', mode => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'store-trial-'))
    expect(runTrial(root.path, mode)).toBe(0)
    const directory = root.path
    expect(readFileSync(join(directory, 'report.xml'), 'utf8')).toContain('tests="2"')
    expect(readFileSync(join(directory, 'coverage/lcov.info'), 'utf8')).toBe(
      `SF:${ordinary}\nend_of_record\nSF:backend/services/second.test.mts\nend_of_record\n`,
    )
  })
  it.each(['merge', 'fallback'])('keeps Bun timings without requesting LCOV (%s)', mode => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'store-trial-'))
    expect(runTrial(root.path, mode)).toBe(0)
    const timings = JSON.parse(readFileSync(join(root.path, 'timings.json'), 'utf8'))
    expect(timings.modules).toHaveLength(2)
    expect(existsSync(join(root.path, 'coverage/lcov.info'))).toBe(false)
  })
  it.each(['skipped', 'missing', 'duplicate', 'push', 'empty', 'conflict', 'unauthorized'])(
    'rejects %s and runs the shard leak check',
    mode => {
      using root = mkdtempDisposableSync(join(tmpdir(), 'store-trial-'))
      expect(runTrial(root.path, mode)).toBe(1)
    },
  )
})
