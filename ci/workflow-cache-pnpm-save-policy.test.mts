import { describe, expect, it } from 'vitest'
import { action, changed, workflow } from './test-helpers/workflow-cache-pnpm-fixtures.mts'
import { workflowCachePnpmViolations } from './workflow-cache-pnpm-policy.mts'

describe('Actions cache saves', () => {
  it.each([
    ['cache', undefined, true],
    ['cache/save', "github.ref == 'refs/heads/topic'", true],
    ['cache/save', "github.ref == 'refs/heads/main' || success()", true],
    ['cache/save', "steps.size.outputs.fits == 'true' && github.ref == 'refs/heads/main'", false],
    ['cache', "${{ github.ref == 'refs/heads/main' }}", false],
    ['cache/restore', undefined, false],
  ] as const)(
    'checks actions/%s with condition %s in workflows and composites',
    (name, condition, rejected) => {
      const steps = [{ uses: `actions/${name}@sha`, if: condition }]
      const sources = changed(`${workflow}extra.yml`, JSON.stringify({ jobs: { test: { steps } } }))
      sources.set(
        `${action}extra/action.yml`,
        JSON.stringify({ runs: { using: 'composite', steps } }),
      )
      const violations = workflowCachePnpmViolations(sources).filter(message =>
        message.includes('cache saves'),
      )
      expect(violations).toHaveLength(rejected ? 2 : 0)
    },
  )
})
