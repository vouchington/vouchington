import { workflowStepScript } from '../../ci/workflow-step-script.mts'
import { spawnSync } from 'node:child_process'
import { mkdtempDisposableSync, readFileSync } from 'node:fs'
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
  const event = mode === 'push' ? 'push' : 'workflow_dispatch'
  const result = spawnSync(
    'bash',
    [
      '-c',
      `
        node() {
          case "$1" in
            --input-type=module) echo 3 ;;
            */backend-bun.mts) command node "$@" ;;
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
                printf 'SF:%s\\nend_of_record' "$file" > "$6/$i/lcov.info"
              done ;;
            *) echo "profile $*" ;;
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
        CI_SHARD_FILES: mode === 'empty' ? '' : `${ordinary} backend/services/second.test.mts`,
        GITHUB_WORKSPACE: process.cwd(),
        GITHUB_EVENT_NAME: selected ? 'pull_request' : event,
        BUN_STORE_TRIAL: String(!selected),
        BUN_SELECTED_STORES: String(selected),
        VITEST_COVERAGE_ENABLED: String(selected),
        VITEST_DIAGNOSTICS: '0',
        VITEST_JUNIT_OUTPUT_FILE: 'report.xml',
        VITEST_TIMINGS_REPORT_FILE: 'timings.json',
        DEADLINE_DUMP_AFTER_SECONDS: '420',
      },
    },
  )
  expect(result.stdout).toContain('Backend leak check passed')
  expect(result.stdout.includes('Missing backend files for selected PR shard')).toBe(
    mode === 'empty',
  )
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
  it('limits automatic store runs to PR selections with coverage and emits V8 records once', () => {
    const gate = jobs['backend-tests'].env.BUN_SELECTED_STORES
    expect(gate).toContain("github.event_name == 'pull_request' && inputs.publish_coverage")
    expect(gate).toContain(
      "needs.prep.outputs.full-suite == 'false' && needs.prep.outputs.shard-files != '{}'",
    )
    const empty = steps.find(
      (step: { run?: string }) => step.run === 'node ci/bun-store-empty-coverage.mts',
    )
    expect(empty.if).toContain("matrix.shard == 1 && (env.BUN_SELECTED_STORES == 'true' ||")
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
  it.each(['skipped', 'missing', 'duplicate', 'push', 'empty'])(
    'rejects %s and runs the shard leak check',
    mode => {
      using root = mkdtempDisposableSync(join(tmpdir(), 'store-trial-'))
      expect(runTrial(root.path, mode)).toBe(1)
    },
  )
})
