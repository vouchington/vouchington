import { readdirSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

// The email template build and shell overhead after the install.
const AFTER_INSTALL_SECONDS = 10

type Step = {
  id?: string
  uses?: string
  with?: Record<string, unknown>
  env?: Record<string, string>
  'timeout-minutes'?: number
}

function yaml(path: string): unknown {
  return parse(readFileSync(path, 'utf8'))
}

const action = yaml('.github/actions/setup-backend/action.yml') as {
  inputs: { 'deadline-seconds': { default: string } }
  runs: { steps: Step[] }
}
const emulator = yaml('.github/actions/restore-aws-emulator/action.yml') as {
  runs: { steps: Step[] }
}

function stallSeconds(steps: Step[], id: string) {
  const env = steps.find(step => step.id === id)?.env
  const minutes = Number(env?.SEGMENT_DOWNLOAD_TIMEOUT_MINS)
  // The cache action reads '0' or '' as its one hour default, which is no bound.
  return minutes > 0 ? minutes * 60 : Number.NaN
}

const lingua = stallSeconds(action.runs.steps, 'lingua')
const aws = stallSeconds(emulator.runs.steps, 'aws')

const callers = readdirSync('.github/workflows')
  .filter(file => file.endsWith('.yml'))
  .flatMap(file => {
    const workflow = yaml(`.github/workflows/${file}`) as {
      env?: Record<string, string>
      jobs?: Record<string, { env?: Record<string, string>; steps?: Step[] }>
    }
    return Object.entries(workflow.jobs ?? {}).flatMap(([name, job]) =>
      (job.steps ?? [])
        .filter(step => step.uses === './.github/actions/setup-backend')
        .map(step => ({
          caller: `${file}#${name}`,
          step,
          skipsLingua:
            (job.env?.LINGUA_RS_SKIP_DOWNLOAD ?? workflow.env?.LINGUA_RS_SKIP_DOWNLOAD) === '1',
        })),
    )
  })

describe('setup-backend optional restores', () => {
  it('finds the callers', () => {
    expect(callers.length).toBeGreaterThan(0)
  })

  it.each(callers)('declares a literal step timeout for $caller', ({ step }) => {
    expect(step['timeout-minutes']).toEqual(expect.any(Number))
  })

  it.each(callers)(
    'leaves $caller time to install after every restore stalls',
    ({ step, skipsLingua }) => {
      const stalls = (skipsLingua ? 0 : lingua) + aws
      const deadline = Number(
        step.with?.['deadline-seconds'] ?? action.inputs['deadline-seconds'].default,
      )

      expect(stalls + deadline + AFTER_INSTALL_SECONDS).toBeLessThanOrEqual(
        Number(step['timeout-minutes']) * 60,
      )
    },
  )
})
