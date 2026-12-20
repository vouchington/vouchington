import { describe, expect, it } from 'vitest'
import { action, base, setup, workflow } from './test-helpers/workflow-cache-pnpm-fixtures.mts'
import { workflowCachePnpmViolations } from './workflow-cache-pnpm-policy.mts'

describe('setup-backend inputs', () => {
  it('checks the default deadline and forwards the deadline and filters', () => {
    const sources = new Map(base)
    const backend = `${action}setup-backend/action.yml`
    const caller = `${workflow}backend.yml`
    sources.set(
      backend,
      `inputs:
  install-filters:
    default: '{./backend/**}...'
  deadline-seconds:
    default: '150'
  install-attempt-timeout-seconds:
    default: '15'
runs:
  using: composite
  steps:
    - uses: ${setup}
      with:
        install-filters: \${{ inputs.install-filters }}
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
    sources.set(
      caller,
      `${job}\n        with:\n          deadline-seconds: 45\n          install-filters: web...`,
    )
    expect(workflowCachePnpmViolations(sources)).toEqual([])
    const valid = sources.get(caller)!
    sources.set(caller, `${valid}\n          install-attempt-timeout-seconds: 16`)
    expect(workflowCachePnpmViolations(sources)).toContain(
      `${caller}#test: setup deadline must fit a retry after an idle install`,
    )
    sources.set(caller, valid)
    const composite = sources.get(backend)!
    sources.set(backend, composite.replace('${{ inputs.install-filters }}', 'web...'))
    expect(workflowCachePnpmViolations(sources)).toContain(
      `${backend}: setup must forward install-filters`,
    )
    sources.set(backend, composite.replace('${{ inputs.install-attempt-timeout-seconds }}', '15'))
    expect(workflowCachePnpmViolations(sources)).toContain(
      `${backend}: setup must forward install-attempt-timeout-seconds`,
    )
    sources.set(backend, composite.replace('${{ inputs.deadline-seconds }}', '150'))
    expect(workflowCachePnpmViolations(sources)).toContain(
      `${backend}: setup must forward deadline-seconds`,
    )
  })
})

describe('pnpm install retry admission', () => {
  it.each([45, 46, 52, 60, 61])('uses the default idle window for blank input at %is', deadline => {
    const sources = new Map(base)
    sources.set(
      `${workflow}static.yml`,
      `jobs:
  static:
    steps:
      - uses: ${setup}
        timeout-minutes: 2
        with:
          deadline-seconds: '${deadline}'
          install-attempt-timeout-seconds: '  '`,
    )
    expect(workflowCachePnpmViolations(sources)).toEqual([])
  })

  it.each([
    ['1001', '1000'],
    ['1000', '1001'],
    ['0x3e8', '1000'],
    ['1000', '1.5'],
    ['0', '1000'],
  ])('rejects %s ms backoff and %s ms grace at the 45s boundary', (backoff, grace) => {
    const sources = new Map(base)
    const caller = `${workflow}static.yml`
    // 7s downloads + 15s idle + two 1s shutdowns + 1s backoff + 20s retry.
    sources.set(
      caller,
      `jobs:
  static:
    steps:
      - uses: ${setup}
        timeout-minutes: 2
        env:
          INSTALL_RETRY_BACKOFF_MS: '${backoff}'
          INSTALL_KILL_GRACE_MS: '${grace}'
        with:
          deadline-seconds: '45'`,
    )
    expect(workflowCachePnpmViolations(sources)).toContain(
      `${caller}#static: setup deadline must fit a retry after an idle install`,
    )
  })
})
