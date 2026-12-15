import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const workflow = parse(readFileSync(new URL('./ghcr-cleanup.yml', import.meta.url), 'utf8'))
const step = workflow.jobs.cleanup.steps.find(
  (candidate: { name?: string }) => candidate.name === 'Prune published container package versions',
)

describe('GHCR cleanup', () => {
  it('prunes on schedule and requires manual opt-in otherwise', () => {
    expect(workflow.on.schedule).toEqual([{ cron: '23 */2 * * *' }])
    expect(workflow.on.workflow_dispatch.inputs.apply).toMatchObject({
      type: 'boolean',
      default: false,
    })
    expect(step.env).toEqual({
      GH_TOKEN: '${{ github.token }}',
      GHCR_OWNER: '${{ github.repository_owner }}',
      GHCR_PACKAGES: 'api worker-cpu worker-io web',
      APPLY: "${{ github.event_name == 'schedule' || inputs.apply }}",
    })
  })

  it.each([
    ['false', '--plan-only'],
    ['true', '--apply'],
  ])('passes the shared budget and mode to tooling for APPLY=%s', (apply, mode) => {
    const output = execFileSync(
      'bash',
      [
        '-ec',
        `
    bash() { echo "$GHCR_OWNER_TYPE $GHCR_DELETE_LIMIT $GHCR_DELETE_BUDGET_SECONDS $*"; }
    ${step.run}
  `,
      ],
      { encoding: 'utf8', env: { APPLY: apply, RUNNER_TEMP: '/runner' } },
    )
    expect(output.trim()).toBe(
      `org 200 450 /runner/vouchington-tooling/node_modules/vouchington-tooling/scripts/gha/ghcr-package-retention.sh --main-history ${mode}`,
    )
  })
})
