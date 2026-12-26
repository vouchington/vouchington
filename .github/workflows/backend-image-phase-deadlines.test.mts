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

// The wrapper rule rejects bare commands. Pin the whole invocation as well so a second
// wrapped command cannot spend the same step's DEADLINE_SECONDS again.
const expectedRuns = {
  smoke: [
    'timeout -k 5s "$DEADLINE_SECONDS" "$GITHUB_ACTION_PATH/api-smoke.sh"',
    'timeout -k 5s "$DEADLINE_SECONDS" "$GITHUB_ACTION_PATH/worker-cpu-smoke.sh"',
    'timeout -k 5s "$DEADLINE_SECONDS" "$GITHUB_ACTION_PATH/worker-io-smoke.sh"',
  ],
  scan: [
    'timeout -k 2s "$DEADLINE_SECONDS" "$GITHUB_ACTION_PATH/install-trivy.sh"',
    'timeout -k 2s "$DEADLINE_SECONDS" ./ci/prepare-trivy-db.sh',
    'timeout -k 2s "$DEADLINE_SECONDS" "$GITHUB_ACTION_PATH/trivy-scan.sh"',
    'timeout -k 2s "$DEADLINE_SECONDS" "$GITHUB_ACTION_PATH/trivy-sbom.sh"',
  ],
}

describe.each(['smoke', 'scan'] as const)('backend image %s phase deadlines', phase => {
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
    expect(bounded.map(step => step.run)).toEqual(expectedRuns[phase])
    const unbounded = bounded.filter(step => !(Number(step.env?.DEADLINE_SECONDS) > 0))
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
