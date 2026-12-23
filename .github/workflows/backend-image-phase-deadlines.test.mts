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
  // The install guard only tests that a binary exists.
  const bounded = action.runs.steps.filter(
    step =>
      step.run &&
      step.if?.includes(`inputs.phase == '${phase}'`) &&
      step.name !== 'Trivy install guard',
  )

  it('bounds every script by its declared deadline', () => {
    expect(bounded.length).toBeGreaterThan(0)
    const unbounded = bounded.filter(
      step =>
        !step.run?.includes('"$DEADLINE_SECONDS"') || !(Number(step.env?.DEADLINE_SECONDS) > 0),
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
