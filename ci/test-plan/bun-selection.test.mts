import { spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { encodeSelection, vitestSelection } from './selection.mts'

const selected = 'modules/selected.test.mts'
const sibling = 'scripts/sibling.test.mts'
const plan = vitestSelection(
  JSON.stringify({
    fallback_triggered: false,
    selected_tests: [
      { test_file: selected, targets: [{ runner: 'vitest', project: 'backend-modules' }] },
      { test_file: sibling, targets: [{ runner: 'vitest', project: 'backend-script-units' }] },
    ],
  }),
)

function launch(selection: string, shardFiles: string) {
  using root = mkdtempDisposableSync(join(tmpdir(), 'bun-selection-'))
  const dir = 'test-helpers/bun-test'
  cpSync(dir, join(root.path, dir), { recursive: true })
  // Keep the real selector, shell, project launcher and Bun child. Only the
  // fixture project and its empty preload stand in for application setup.
  writeFileSync(join(root.path, dir, 'preload.mts'), '')
  mkdirSync(join(root.path, 'ci'))
  symlinkSync(resolve('ci/test-plan'), join(root.path, 'ci/test-plan'), 'dir')
  writeFileSync(
    join(root.path, 'vitest.config.mts'),
    "export default {test:{projects:[{test:{name:'backend-modules',include:['modules/*.test.mts']}}]}}",
  )
  mkdirSync(join(root.path, 'modules'))
  mkdirSync(join(root.path, 'scripts'))
  writeFileSync(
    join(root.path, selected),
    "import {it,expect} from 'vitest'; it('planned', () => expect(1).toBe(1))",
  )
  for (const file of [sibling, 'modules/unselected.test.mts']) {
    writeFileSync(join(root.path, file), "throw new Error('outside intended selection')")
  }
  const result = spawnSync(
    'bash',
    [
      '-c',
      'source ci/test-plan/vitest-args.sh && run_vitest_with_selection bun --no-env-file test-helpers/bun-test/run.mts backend-modules --junit result.xml',
    ],
    {
      cwd: root.path,
      encoding: 'utf8',
      env: {
        ...process.env,
        CI_TEST_SELECTION: selection,
        CI_SHARD_FILES: shardFiles,
        CI_SHARD: '2/2',
        VITEST_MAX_WORKERS: '1',
        VITEST_COVERAGE_ENABLED: 'false',
        VITEST_CI_REPORTERS: 'run',
      },
    },
  )
  return {
    status: result.status,
    stdout: result.stdout,
    report: result.status === 0 ? readFileSync(join(root.path, 'result.xml'), 'utf8') : '',
  }
}

describe('no-mistakes selections through bun test', () => {
  it.each(['plan', 'shard'])('executes exactly the owned selection from a %s', source => {
    const files = plan.get('backend-modules') ?? []
    expect(files).toEqual([selected, sibling])
    const result =
      source === 'plan'
        ? launch(encodeSelection(files), 'modules/unselected.test.mts')
        : launch('', files.join(' '))
    expect(result.status).toBe(0)
    expect(result.report).toContain(`file="${selected}"`)
    expect(result.report).toContain('name="planned"')
    expect(result.report).not.toContain('unselected.test.mts')
    expect(result.report).not.toContain(sibling)
  })
  it('rejects an explicit empty plan without falling through to a shard', () => {
    const result = launch(encodeSelection([]), selected)
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('An empty Vitest selection reached a test job')
  })
})
