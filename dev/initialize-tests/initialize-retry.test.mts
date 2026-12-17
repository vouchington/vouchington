import { describe, expect, it } from 'vitest'

import { makeWorktreeDir, runInitializeHelperStatus } from '../test-helpers/initialize.mts'

describe('initialize retry helpers', () => {
  it('retries a transient command failure until it succeeds', async () => {
    const cwd = await makeWorktreeDir('feature-retry-success')

    const result = await runInitializeHelperStatus({
      cwd,
      script: `
        attempts=0
        sleep() { :; }
        flaky_command() {
          attempts=$((attempts + 1))
          [ "$attempts" -ge 3 ]
        }
        retry_command 3 0 "flaky command" flaky_command
        printf 'attempts=%s\\n' "$attempts"
      `,
    })

    expect(result.code).toBe(0)
    expect(result.stdout).toContain('attempt 1 failed for flaky command')
    expect(result.stdout).toContain('attempt 2 failed for flaky command')
    expect(result.stdout).toContain('attempts=3')
  })

  it('returns the final command status after exhausting retries', async () => {
    const cwd = await makeWorktreeDir('feature-retry-failure')

    const result = await runInitializeHelperStatus({
      cwd,
      script: `
        attempts=0
        sleep() { :; }
        always_fails() {
          attempts=$((attempts + 1))
          return 7
        }
        set +e
        retry_command 2 0 "always fails" always_fails
        status=$?
        set -e
        printf 'status=%s attempts=%s\\n' "$status" "$attempts"
      `,
    })

    expect(result.code).toBe(0)
    expect(result.stdout).toContain('attempt 1 failed for always fails')
    expect(result.stdout).toContain('status=7 attempts=2')
  })
})
