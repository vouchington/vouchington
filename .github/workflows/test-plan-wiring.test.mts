import { readFileSync } from 'node:fs'

import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

type Job = {
  env?: Record<string, string>
  if?: string
  needs?: string[]
  outputs?: Record<string, string>
  'runs-on'?: string
  permissions?: Record<string, string>
  steps?: Array<{ id?: string; run?: string; name?: string; env?: Record<string, string> }>
  with?: Record<string, unknown>
}

const { jobs } = parse(readFileSync('.github/workflows/backend-web.yml', 'utf8')) as {
  jobs: Record<string, Job>
}

describe('PR test planner wiring', () => {
  it('computes both plans in a single read-only job and scopes its token to range resolution', () => {
    const plan = jobs['plan']!
    expect(plan['runs-on']).toBe('ubuntu-latest')
    expect(plan.permissions).toEqual({ contents: 'read', 'pull-requests': 'read' })
    expect(plan.env?.['GH_TOKEN']).toBeUndefined()
    expect(plan.steps?.filter(step => step.env?.['GH_TOKEN']).map(step => step.name)).toEqual([
      'Resolve test range and full-suite labels',
    ])
    expect(plan.outputs).toHaveProperty('playwright')
    expect(plan.outputs).toHaveProperty('backend-unit')
  })

  it('checks the query-profile baseline only after a full Backend unit run', () => {
    const unit = parse(readFileSync('.github/workflows/tests-backend-unit.yml', 'utf8')) as {
      jobs: Record<string, Job>
    }
    const prep = unit.jobs['prep']
    const assignment = prep?.steps?.find(step => step.run?.includes('ci/vitest/shard-files.mts'))
    const evidence = Object.entries(prep?.outputs ?? {}).find(
      ([, value]) => value === `\${{ steps.${assignment?.id}.outputs.full-suite }}`,
    )?.[0]
    expect(evidence).toBeDefined()
    expect(unit.jobs['check-query-profile-baseline']?.if).toContain(
      `needs.prep.outputs.${evidence} == 'true' && needs.backend-tests.result == 'success'`,
    )
  })

  it.each(['backend-credentialed', 'playwright-credentialed'])(
    'runs all of %s on a credentialed path match even for an empty or partial plan',
    suite => {
      expect(jobs['plan']?.outputs?.[suite]).toBe(
        `\${{ needs.changes.outputs.${suite} != 'true' && steps.publish.outputs.${suite} || '' }}`,
      )
    },
  )

  it.each([
    ['test-playwright-credentialed', 'playwright-credentialed'],
    ['test-backend-credentialed', 'backend-credentialed'],
    ['test-backend-modules', 'backend-modules'],
    ['test-backend-unit', 'backend-unit'],
    ['test-web', 'web'],
    ['test-web-api', 'web-api'],
    ['test-web-integration', 'web-integration'],
    ['test-playwright', 'playwright'],
  ])('lets %s run on a missing plan and skip a successful empty selection', (job, output) => {
    const suite = jobs[job]!
    expect(suite.needs).toContain('plan')
    expect(suite.if).toContain('!cancelled()')
    expect(suite.if).toContain(`needs.plan.outputs.${output} != '[]'`)
    expect(suite.with?.['test_selection']).toBe(`\${{ needs.plan.outputs.${output} }}`)
  })
})
