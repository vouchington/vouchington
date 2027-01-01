import { readFileSync } from 'node:fs'

import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'

type Step = {
  id?: string
  uses?: string
  if?: string
  run?: string
  env?: Record<string, string>
  with?: Record<string, unknown>
  'continue-on-error'?: boolean
}
type Job = {
  needs?: string | string[]
  if?: string
  outputs?: Record<string, string>
  steps?: Step[]
}
type Workflow = {
  name?: string
  'run-name'?: string
  on?: Record<string, unknown>
  concurrency?: { group?: string; 'cancel-in-progress'?: unknown }
  permissions?: unknown
  jobs?: Record<string, Job>
}

const dir = '.github/workflows'
const read = (file: string) => readFileSync(`${dir}/${file}.yml`, 'utf8')
const mainTests = load(read('main-tests')) as Workflow
const needsOf = (job: Job): string[] => [job.needs ?? []].flat()

// Every deploy route runs only after Main tests, one run at a time per route, builds the tested
// commit, and reports intent under the job name vouchington-infra keys on.
const routes = [
  ['main-backend', 'Main CI (backend)', 'backend-deploy-gate', 'backend-deploy-intent'],
  ['main-web', 'Main CI (web)', 'web-deploy-gate', 'web-deploy-intent'],
  [
    'main-cloudflare-worker',
    'Main CI (cloudflare-worker)',
    'cloudflare-worker-deploy-gate',
    'cloudflare-worker-deploy-intent',
  ],
  ['main-lambdas', 'Main CI (lambdas)', 'lambdas-deploy-gate', 'lambdas-deploy-intent'],
  ['main-storybook', 'Main CI (storybook)', 'storybook-deploy-gate', 'storybook-deploy-intent'],
  ['docs-publish', 'Docs Publish', 'none', 'docs-deploy-intent'],
  ['sync-articles', 'Sync Articles', 'none', 'articles-deploy-intent'],
] as const

describe('deploy workflows', () => {
  it.each(routes)(
    '%s deploys only after Main tests, at the tested commit',
    (file, name, _g, intent) => {
      const text = read(file)
      const workflow = load(text) as Workflow
      expect(workflow.name).toBe(name)
      // decide.sh reads the built commit back from the title this produces.
      expect(workflow['run-name']).toBe(`${name} deploy \${{ github.event.workflow_run.head_sha }}`)
      expect(workflow.on).toEqual({
        workflow_run: { workflows: ['Main tests'], types: ['completed'], branches: ['main'] },
      })
      expect(workflow.concurrency).toEqual({ group: file, 'cancel-in-progress': false })
      expect(workflow.permissions).toEqual({})
      const jobs = workflow.jobs ?? {}
      expect(Object.keys(jobs)).toContain(intent)
      expect(needsOf(jobs[intent]!)).toHaveLength(2)
      for (const [id, job] of Object.entries(jobs))
        expect([id, id === 'gate' || needsOf(job).length > 0]).toEqual([id, true])
      // Nothing after the gate builds the default branch tip: each checkout names the tested SHA.
      // The intent job's checkout is the default branch tip, for the freshness script only.
      const afterGateAll = text.slice(text.indexOf('\n  detect-'))
      const intentStart = afterGateAll.indexOf(`\n  ${intent}:`)
      const intentEnd = afterGateAll.slice(intentStart + 1).search(/\n {2}[a-z][a-z-]*:\n/u)
      const afterGate =
        afterGateAll.slice(0, intentStart) +
        (intentEnd === -1 ? '' : afterGateAll.slice(intentStart + 1 + intentEnd))
      for (const checkout of afterGate.split('actions/checkout@').slice(1)) {
        expect(checkout.split('timeout-minutes')[0]).toContain(
          'ref: ${{ github.event.workflow_run.head_sha }}',
        )
      }
      expect(text).not.toContain('github.sha')
    },
  )

  it.each(routes.filter(route => route[2] !== 'none'))(
    '%s reads a gate job that main-tests.yml defines',
    (file, _name, gate) => {
      expect(Object.keys(mainTests.jobs ?? {})).toContain(gate)
      expect(read(file)).toContain(`GATE_JOB: ${gate}`)
    },
  )

  it.each(routes)(
    '%s records its deployed commit as the next run baseline',
    (file, _n, _g, intent) => {
      const area = intent.replace(/-deploy-intent$/u, '')
      const steps = (load(read(file)) as Workflow).jobs?.[intent]?.steps ?? []
      const calls = steps.filter(step => step.uses === './.github/actions/deploy-intent')
      expect(calls.map(step => step.with)).toEqual([{ area, workflow: file }])
    },
  )

  it.each([
    ['main-cloudflare-worker', 'cloudflare-worker'],
    ['main-lambdas', 'lambdas'],
    ['main-storybook', 'storybook'],
    ['docs-publish', 'docs'],
  ])('%s compares dependencies only when the lockfile alone changed', (file, area) => {
    const job = (load(read(file)) as Workflow).jobs?.['detect-changes']
    const steps = job?.steps ?? []
    const paths = steps.find(step => step.id === 'paths')
    const compare = steps.find(step => step.id === 'dependencies')
    const setup = steps.find(step => step.uses?.includes('/setup-node-pnpm@'))
    const lockfileOnly = `steps.paths.outputs.${area}_files == '["pnpm-lock.yaml"]'`
    expect(paths?.with?.['list-files']).toBe('json')
    // A failed step leaves no output, and the path filter's `true` then deploys the area.
    for (const step of [setup, compare])
      expect(step).toMatchObject({ if: lockfileOnly, 'continue-on-error': true })
    expect(compare?.env?.AREA).toBe(area)
    expect(job?.outputs?.changed).toBe(
      `\${{ needs.gate.outputs.base == '' && 'true' || steps.dependencies.outputs.changed || steps.paths.outputs.${area} }}`,
    )
  })

  it('the deploy-intent action uploads deploy-intent-<area> for 7 days', () => {
    const action = load(readFileSync('.github/actions/deploy-intent/action.yml', 'utf8')) as {
      runs?: { steps?: Step[] }
    }
    const uploads = (action.runs?.steps ?? []).filter(step =>
      step.uses?.startsWith('actions/upload-artifact@'),
    )
    expect(uploads).toHaveLength(1)
    expect(uploads[0]?.with).toMatchObject({
      name: 'deploy-intent-${{ inputs.area }}',
      'retention-days': 7,
    })
  })
})
