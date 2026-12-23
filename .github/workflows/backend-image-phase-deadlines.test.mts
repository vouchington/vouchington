import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

// Room for the unbounded setup actions, shell overhead and the artifact upload.
const REPORTING_SECONDS = 15

type Step = {
  name?: string
  uses?: string
  if?: string
  run?: string
  env?: Record<string, string>
  with?: Record<string, unknown>
  'timeout-minutes'?: number
}

const action = parse(readFileSync('.github/actions/build-backend-images/action.yml', 'utf8')) as {
  runs: { steps: Step[] }
}
const caller = parse(readFileSync('.github/workflows/publish-backend-images.yml', 'utf8')) as {
  jobs: { build: { steps: Step[] } }
}

describe.each(['smoke', 'scan'])('backend image %s phase deadlines', phase => {
  // Every run step is bounded unless it is limited to another phase or named here: one reads a
  // checked-in flag, the other only tests that a binary exists.
  const exempt = ['Set backend image set', 'Trivy install guard']
  const bounded = action.runs.steps.filter(
    step =>
      step.run &&
      !exempt.includes(step.name ?? '') &&
      (!step.if?.includes('inputs.phase ==') || step.if.includes(`inputs.phase == '${phase}'`)),
  )

  it('bounds every script by its declared deadline', () => {
    expect(bounded.length).toBeGreaterThan(0)
    const unbounded = bounded.filter(
      step =>
        !/^timeout -k \d+s "\$DEADLINE_SECONDS" /.test(step.run ?? '') ||
        !(Number(step.env?.DEADLINE_SECONDS) > 0),
    )
    expect(unbounded.map(step => step.name)).toEqual([])
  })

  it('fits inside the caller step with room to report', () => {
    const call = caller.jobs.build.steps.find(
      step => step.uses === './.github/actions/build-backend-images' && step.with?.phase === phase,
    )
    const total = bounded.reduce((sum, step) => sum + Number(step.env?.DEADLINE_SECONDS), 0)

    expect(total).toBeLessThanOrEqual(Number(call?.['timeout-minutes']) * 60 - REPORTING_SECONDS)
  })
})
