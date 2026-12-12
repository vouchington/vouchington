import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import type { WorkflowStep } from '../test-helpers/workflow-fixtures.mts'

type Job = {
  name?: string
  needs?: string | string[]
  uses?: string
  steps?: WorkflowStep[]
}

const workflow = parse(readFileSync('.github/workflows/gitleaks.yml', 'utf8')) as {
  on: Record<string, unknown>
  jobs: Record<string, Job>
}

describe('required gitleaks check', () => {
  it('calls the pinned scanner on every pull request and merge group', () => {
    expect(workflow.on.pull_request).toBeNull()
    expect(workflow.on.merge_group).toEqual({ types: ['checks_requested'] })
    const scan = workflow.jobs['gitleaks-scan']!
    expect(scan.uses).toMatch(
      /^vouchington\/vouchington-tooling\/\.github\/workflows\/gitleaks\.yml@[0-9a-f]{40}$/,
    )
    expect(scan).not.toHaveProperty('if')
    expect(scan).not.toHaveProperty('continue-on-error')
  })

  it('requires scan success under the name used by branch protection', () => {
    const gate = workflow.jobs.gitleaks!
    expect(gate.name ?? 'gitleaks').toBe('gitleaks')
    expect([gate.needs].flat()).toEqual(['gitleaks-scan'])
    expect(gate).not.toHaveProperty('continue-on-error')
    expect(gate.steps).toHaveLength(1)
    const step = gate.steps![0]!
    expect(step).not.toHaveProperty('if')
    expect(step).not.toHaveProperty('continue-on-error')
    expect(step.env?.SCAN_RESULT).toBe('${{ needs.gitleaks-scan.result }}')
    expect(step.run?.trim()).toBe('test "$SCAN_RESULT" = success')
  })
})
