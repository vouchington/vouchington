import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

type Step = { env?: Record<string, string> }
type Job = { services?: Record<string, { image?: string; options?: string }>; steps?: Step[] }

const workflow = parse(readFileSync('.github/workflows/forward-clock.yml', 'utf8')) as {
  jobs: Record<string, Job>
}
const suites = workflow.jobs.suites

function stepImage(variable: string) {
  return suites.steps?.map(step => step.env?.[variable]).find(Boolean)
}

describe('forward-clock images', () => {
  it.each([
    ['valkey-image', 'VALKEY_IMAGE'],
    ['pgvector-image', 'POSTGRES_IMAGE'],
  ])('%s is pulled by the runner at the same ref the start script runs', (service, variable) => {
    const declared = suites.services?.[service]
    expect(declared?.image).toBeTruthy()
    expect(declared?.image).toBe(stepImage(variable))
    // The runner prints a service container's whole log at teardown; this idle copy has no use for it.
    expect(declared?.options).toContain('--log-driver none')
  })

  it.each(['forward-clock-start-valkey.sh', 'forward-clock-start-postgres.sh'])(
    '%s leaves the pull to the runner',
    file => {
      const script = readFileSync(`.github/workflows/${file}`, 'utf8')
      expect(script).not.toMatch(/docker pull/u)
      expect(script).toContain('docker run --pull=never')
    },
  )
})
