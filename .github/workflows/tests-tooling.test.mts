import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import {
  TOOLING_HANG_GRACE_MS,
  TOOLING_HANG_WALL_CLOCK_MS,
} from '../../ci/tooling-test-hang-watchdog.mts'

type Step = { run?: string; 'timeout-minutes'?: number }

describe('tooling watchdog', () => {
  it('leaves time for diagnostics and worker cleanup before GitHub cancels the step', () => {
    const workflow = parse(readFileSync('.github/workflows/tests-tooling.yml', 'utf8')) as {
      jobs: { tooling: { steps: Step[] } }
    }
    const step = workflow.jobs.tooling.steps.find(candidate =>
      candidate.run?.includes('ci/tooling-test-runner.mts'),
    )
    const minutes = step?.['timeout-minutes']
    expect(minutes).toBeTypeOf('number')
    expect(TOOLING_HANG_WALL_CLOCK_MS + TOOLING_HANG_GRACE_MS).toBeLessThan(minutes! * 60_000)
  })
})
