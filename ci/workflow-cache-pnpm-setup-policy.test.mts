import { describe, expect, it } from 'vitest'
import { action, base, setup, workflow } from './test-helpers/workflow-cache-pnpm-fixtures.mts'
import { workflowCachePnpmViolations } from './workflow-cache-pnpm-policy.mts'

describe('setup-backend deadlines', () => {
  it.each([
    [45, 17],
    [60, 23],
  ])('checks the default and forwarded retry budget for a %is deadline', (deadline, attempt) => {
    const sources = new Map(base)
    const backend = `${action}setup-backend/action.yml`
    const caller = `${workflow}backend.yml`
    sources.set(
      backend,
      `inputs:
  deadline-seconds:
    default: '150'
  install-attempt-timeout-seconds:
    default: '80'
runs:
  using: composite
  steps:
    - uses: ${setup}
      with:
        install-attempt-timeout-seconds: \${{ inputs.install-attempt-timeout-seconds }}
        deadline-seconds: \${{ inputs.deadline-seconds }}`,
    )
    const job = `jobs:
  test:
    steps:
      - uses: ./.github/actions/setup-backend
        timeout-minutes: 2`
    sources.set(caller, job)
    const violation = `${caller}#test: deadline is not below the step cap`
    expect(workflowCachePnpmViolations(sources)).toContain(violation)
    sources.set(caller, `${job}\n        with:\n          deadline-seconds: 120`)
    expect(workflowCachePnpmViolations(sources)).toContain(violation)
    sources.set(caller, `${job}\n        with:\n          deadline-seconds: ${deadline}`)
    expect(workflowCachePnpmViolations(sources)).toContain(
      `${caller}#test: setup deadline must fit two install attempts and backoff`,
    )
    sources.set(
      caller,
      `${job}\n        with:\n          deadline-seconds: ${deadline}\n          install-attempt-timeout-seconds: ${attempt}\n          warm-emulator: true`,
    )
    expect(workflowCachePnpmViolations(sources)).toContain(
      `${caller}#test: setup deadline must fit two install attempts and backoff`,
    )
    sources.set(
      caller,
      `${sources.get(caller)}\n        env:\n          INSTALL_KILL_GRACE_MS: '1000'\n          INSTALL_RETRY_BACKOFF_MS: '1000'`,
    )
    expect(workflowCachePnpmViolations(sources)).toEqual([])
    const valid = sources.get(caller)!
    for (const backoff of ['1001', '0', '1e3', '1.5']) {
      sources.set(caller, valid.replace("BACKOFF_MS: '1000'", `BACKOFF_MS: '${backoff}'`))
      expect(workflowCachePnpmViolations(sources)).toContain(
        `${caller}#test: setup deadline must fit two install attempts and backoff`,
      )
    }
    sources.set(caller, valid)
    sources.set(backend, sources.get(backend)!.replace('${{ inputs.deadline-seconds }}', '150'))
    expect(workflowCachePnpmViolations(sources)).toContain(
      `${backend}: setup must forward deadline-seconds`,
    )
  })
})

describe('pnpm install retry admission', () => {
  it.each([
    ['26', '10000'],
    ['025', '10000'],
    ['2.5e1', '10000'],
    ['25', '0x3e8'],
    ['25', '1.5'],
    ['25', '0'],
  ])('rejects an attempt of %s seconds with %s ms grace', (attempt, grace) => {
    const sources = new Map(base)
    const caller = `${workflow}static.yml`
    // 90s minus downloads and backoff leaves 70s. Two 25s attempts and
    // both 10s cleanup periods fit exactly. Counting only one would allow 26s.
    sources.set(
      caller,
      `jobs:
  static:
    steps:
      - uses: ${setup}
        timeout-minutes: 2
        env:
          INSTALL_KILL_GRACE_MS: '${grace}'
        with:
          deadline-seconds: '90'
          install-attempt-timeout-seconds: '${attempt}'`,
    )
    expect(workflowCachePnpmViolations(sources)).toContain(
      `${caller}#static: setup deadline must fit two install attempts and backoff`,
    )
  })
})
