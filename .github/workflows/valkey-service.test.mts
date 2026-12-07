import { readdirSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

type Step = { uses?: string; if?: string; with?: Record<string, string> }
type Job = {
  services?: Record<string, { options?: string; ports?: unknown[] }>
  steps?: Step[]
}

const workflowsDir = '.github/workflows'

function jobsUsing(action: string) {
  const found: Array<{ label: string; job: Job }> = []
  for (const name of readdirSync(workflowsDir).filter(file => file.endsWith('.yml'))) {
    const workflow = parse(readFileSync(`${workflowsDir}/${name}`, 'utf8')) as {
      jobs?: Record<string, Job>
    }
    for (const [id, job] of Object.entries(workflow.jobs ?? {})) {
      if (job.steps?.some(step => step.uses === action)) found.push({ label: `${name}:${id}`, job })
    }
  }
  return found
}

describe('Valkey job service', () => {
  const jobs = jobsUsing('./.github/actions/configure-valkey')

  it('is used by the jobs that need Valkey', () => {
    expect(jobs.length).toBeGreaterThan(0)
  })

  it.each(jobs.map(({ label, job }) => [label, job] as const))(
    '%s lets the runner pull and wait for a quiet, tmpfs-backed service',
    (_label, job) => {
      const valkey = job.services?.valkey
      expect(valkey?.ports).toEqual([6379])
      const options = valkey?.options ?? ''
      // The runner prints a service container's whole log at teardown; the search module's
      // startup warnings would add about 23 KB to every green job.
      expect(options).toContain('--log-driver none')
      expect(options).toContain('--health-cmd "valkey-cli ping"')
      expect(options).toContain('--tmpfs /data:rw,size=64m')
    },
  )

  it.each(jobs.map(({ label, job }) => [label, job] as const))(
    '%s prints Valkey diagnostics only on failure',
    (_label, job) => {
      const info = job.steps?.filter(step => step.uses === './.github/actions/valkey-info')
      expect(info).toHaveLength(1)
      expect(info?.[0]?.if).toMatch(/^(failure\(\)|\$\{\{ failure\(\))/u)
      expect(info?.[0]?.with?.container).toBe('${{ job.services.valkey.id }}')
    },
  )

  it('pulls no Valkey image outside a job service', () => {
    expect(jobsUsing('./.github/actions/start-valkey')).toEqual([])
  })
})
