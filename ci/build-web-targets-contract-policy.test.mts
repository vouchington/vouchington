import { describe, expect, it } from 'vitest'

import {
  boundedSeconds,
  buildWebTargetsContractViolations,
  expectedMinutes,
  readDeadlines,
  runnerParityViolations,
  timeoutViolations,
  type Deadlines,
} from './build-web-targets-contract-policy.mts'

const deadlines: Deadlines = {
  lookup: 7,
  compilerRestore: 39,
  archive: 17,
  restore: 120,
  verify: 30,
  build: 150,
  killGrace: 13,
}
const action = `runs:
  using: composite
  steps:
    - name: Locate compiler cache on main
      run: timeout -k 2s 5s node ci/latest-timings-run.mts
    - name: Restore compiler cache from a main push
      run: |
        timeout -k 2s 5s gh api
        timeout -k 2s 20s bash download-artifact
        timeout -k 2s 8s tar --zstd -xf compiler.tar.zst
    - name: Archive web runtime with symlinks and executable modes
      run: timeout -k 2s 15s tar -cf runtime.tar.zst
    - name: Restore shared web build runtime paths
      run: |
        timeout -k 5s 100s bash download-artifact
        timeout -k 5s 10s tar --zstd -xf runtime.tar.zst
    - name: Validate restored web build runtime paths
      run: bash "$GITHUB_WORKSPACE/ci/build-infra/validate-restored-web-targets.sh"
    - name: Build web targets
      run: bash "$GITHUB_WORKSPACE/ci/build-infra/build-web-targets.sh"
`
const restoredTargetsScript =
  'python3 "$GITHUB_WORKSPACE/node_modules/vouchington-tooling/scripts/run-bounded.py" 30 node ci/web-build-cache-manifest.mts verify\n'
const buildTargetsScript =
  'python3 "$GITHUB_WORKSPACE/node_modules/vouchington-tooling/scripts/run-bounded.py" 150 node ci/setup-web-integration.mts\n'
const producer = `jobs:
  static-web:
    runs-on: label-one
    steps:
      - uses: ./.github/actions/build-web-targets
        timeout-minutes: 5
        with:
          shared-build-cache-mode: producer
`
const consumer = `jobs:
  test:
    runs-on: label-one
    steps:
      - uses: ./.github/actions/build-web-targets
        timeout-minutes: 4
        with:
          shared-build-cache-mode: consumer
`
const sources = new Map([
  ['.github/actions/build-web-targets/action.yml', action],
  ['ci/build-infra/validate-restored-web-targets.sh', restoredTargetsScript],
  ['ci/build-infra/build-web-targets.sh', buildTargetsScript],
  ['.github/workflows/checks-static.yml', producer],
  ['.github/workflows/test.yml', consumer],
])

describe('build-web-targets contracts', () => {
  it('accepts matching producer and consumer workflows', () => {
    expect(buildWebTargetsContractViolations(sources)).toEqual([])
  })

  it('reports jobs that split the producer and a consumer across runner labels', () => {
    expect(
      runnerParityViolations([
        { job: 'a.yml#build', runsOn: 'label-one', mode: 'producer' },
        { job: 'b.yml#test', runsOn: 'label-two', mode: 'consumer' },
        { job: 'c.yml#test', runsOn: '${{ inputs.runner }}', mode: 'consumer' },
      ]),
    ).toEqual([
      'c.yml#test: runs-on must be one literal label, got "${{ inputs.runner }}"',
      'build-web-targets jobs span more than one runner label (label-one: a.yml#build; label-two: b.yml#test)',
    ])
  })

  it('rejects a mismatched runner in a finite workflow', () => {
    const broken = new Map(sources)
    broken.set('.github/workflows/test.yml', consumer.replace('label-one', 'label-two'))
    expect(buildWebTargetsContractViolations(broken)).toEqual([
      'build-web-targets jobs span more than one runner label (label-one: checks-static.yml#static-web; label-two: test.yml#test)',
    ])
  })

  it('budgets one watchdog and upload margin on each independent path', () => {
    expect(readDeadlines(action, sources)).toEqual(deadlines)
    expect(expectedMinutes(deadlines, 'producer')).toBe(5)
    expect(expectedMinutes({ ...deadlines, compilerRestore: 53 }, 'producer')).toBe(5)
    expect(expectedMinutes({ ...deadlines, compilerRestore: 54 }, 'producer')).toBe(6)
    expect(expectedMinutes(deadlines, 'consumer')).toBe(4)
    expect(
      timeoutViolations([{ job: 'test', mode: 'consumer', timeoutMinutes: undefined }], deadlines),
    ).toEqual(['test: timeout-minutes is undefined, expected 4 for consumer'])
  })

  it('rejects a broken caller timeout through the whole policy', () => {
    const broken = new Map(sources)
    broken.set(
      '.github/workflows/test.yml',
      consumer.replace('timeout-minutes: 4', 'timeout-minutes: 6'),
    )
    expect(buildWebTargetsContractViolations(broken)).toEqual([
      'test.yml#test: timeout-minutes is 6, expected 4 for consumer',
    ])
  })

  it('rejects an action script reference without its tracked source input', () => {
    const missingScript = new Map(sources)
    missingScript.delete('ci/build-infra/build-web-targets.sh')

    expect(() => buildWebTargetsContractViolations(missingScript)).toThrow(
      'Missing ci/build-infra/build-web-targets.sh',
    )
  })

  it('rejects an action step that does not invoke its workspace script', () => {
    const invalidAction = new Map(sources)
    invalidAction.set(
      '.github/actions/build-web-targets/action.yml',
      action.replace(
        'bash "$GITHUB_WORKSPACE/ci/build-infra/build-web-targets.sh"',
        'echo unbounded',
      ),
    )

    expect(() => buildWebTargetsContractViolations(invalidAction)).toThrow(
      'build-web-targets step Build web targets must run a workspace script',
    )
  })

  it('requires the tracked composite action and producer caller', () => {
    const missingAction = new Map(sources)
    missingAction.delete('.github/actions/build-web-targets/action.yml')
    expect(() => buildWebTargetsContractViolations(missingAction)).toThrow(
      'Missing .github/actions/build-web-targets/action.yml',
    )

    const missingProducer = new Map(sources)
    missingProducer.delete('.github/workflows/checks-static.yml')
    expect(buildWebTargetsContractViolations(missingProducer)).toEqual([
      'build-web-targets must have producer and consumer callers',
      'checks-static.yml#static-web must call build-web-targets',
    ])
  })

  it('rejects a composite that leaves a step unbounded', () => {
    expect(() =>
      boundedSeconds('node ci/setup-web-integration.mts', 'node ci/setup-web-integration\\.mts'),
    ).toThrow('under run-bounded.py')
    expect(() => readDeadlines(action.replace('timeout -k 5s 100s ', ''), sources)).toThrow(
      'bound Restore shared web build runtime paths',
    )
  })
})
