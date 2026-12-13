import { readFileSync } from 'node:fs'

import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'

type Job = {
  concurrency?: { group?: string; 'cancel-in-progress'?: unknown }
  with?: Record<string, unknown>
  if?: string
  name?: string
  needs?: string | string[]
  permissions?: Record<string, string>
  secrets?: Record<string, string>
  steps?: Array<{ uses?: string; with?: Record<string, unknown> }>
  uses?: string
}
type Workflow = {
  concurrency?: { group?: string; 'cancel-in-progress'?: unknown }
  jobs?: Record<string, Job>
  on?: Record<string, { secrets?: Record<string, unknown>; types?: string[] } | null>
  permissions?: unknown
}

const workflowsDir = '.github/workflows'
const detectChanges = './.github/workflows/ci-detect-changes.yml'
const resultGateAction = 'vouchington/vouchington-tooling/.github/actions/ci-required-result-gate@'
// Jobs whose results the required gate does not consume directly, by area. The live-provider checks
// (backend) and the credentialed browser checks against real cloud resources (web) fail a run
// without failing the gate (docs/development/tests.md#live-provider-smoke-checks).
// The EXPLAIN planner feeds its suite, which falls back to all shards if planning fails.
const nonBlockingJobs: Record<string, string[]> = {
  backend: ['test-backend-credentialed', 'explain-shard-selection', 'static-gate'],
  web: ['test-playwright-credentialed', 'static-gate'],
}
// Pull requests only: the expensive suites wait for the repository-wide static analysis that the
// area workflow calls itself, because a job cannot `needs:` the Static workflow. The `static-gate`
// job reports the required `static` check there, and the Static workflow has no pull request run.
const staticAnalysisGated = new Set([
  'test-backend-unit',
  'test-explain-analyze',
  'test-playwright',
  'test-web',
  'test-web-api',
  'test-web-integration',
  'storybook',
])
// Producer jobs that prepare test inputs before a suite starts.
const preparations: Record<string, string[]> = {
  backend: ['prepare-postgres', 'explain-shard-selection'],
}

const readWorkflow = (path: string): Workflow => load(readFileSync(path, 'utf8')) as Workflow
// Merge-group fail-fast jobs sit beside the suites and are not part of the gate DAG; see
// merge-group-self-cancel.test.mts.
const withoutCancelJobs = (workflow: Workflow): Workflow => ({
  ...workflow,
  jobs: Object.fromEntries(
    Object.entries(workflow.jobs ?? {}).filter(
      ([id]) => !id.startsWith('cancel-') && id !== 'stop-sibling-workflows',
    ),
  ),
})
const needsOf = (job: Job): string[] => [job.needs ?? []].flat()
const nightly = readWorkflow(`${workflowsDir}/nightly.yml`)
const mainTests = readWorkflow(`${workflowsDir}/main-tests.yml`)
// Backend and web run their full suites from main-tests.yml; nightly keeps the other areas.
const mainTestsAreas = new Set(['backend', 'web'])
const backendWeb = readWorkflow(`${workflowsDir}/backend-web.yml`)
const areas = ['backend', 'cloudflare-worker', 'lambdas', 'static', 'tooling', 'web'].map(area => {
  const combined = mainTestsAreas.has(area)
  const fullWorkflow = combined ? backendWeb : readWorkflow(`${workflowsDir}/${area}.yml`)
  const workflow = withoutCancelJobs(fullWorkflow)
  if (combined) {
    const jobs = workflow.jobs ?? {}
    const other = area === 'web' ? 'backend' : 'web'
    const otherJobs = new Set([other, ...(nonBlockingJobs[other] ?? []), ...needsOf(jobs[other]!)])
    workflow.jobs = Object.fromEntries(
      Object.entries(jobs).filter(
        ([id]) => ['changes', 'static-analysis'].includes(id) || !otherJobs.has(id),
      ),
    )
  }
  return { area, caller: nightly.jobs?.[area], fullWorkflow, workflow }
})
const nightlyAreas = areas.filter(({ area }) => !mainTestsAreas.has(area))
// Every area but static selects itself from the changed files.
const selectedAreas = areas.filter(({ area }) => area !== 'static')
// Backend static runs in parallel with its suites; the area gate still requires it.
const parallelStaticAreas = new Set(['backend'])
// Image jobs publish or validate artifacts, so they alone still wait for static in those areas.
const staticGatedImageJobs = new Set(['validate-backend-images', 'publish-backend-images'])

describe('area workflows', () => {
  it('runs the other area workflows from nightly, one job per area', () => {
    expect(Object.keys(nightly.on ?? {}).toSorted()).toEqual(['schedule', 'workflow_dispatch'])
    expect(nightly.concurrency?.['cancel-in-progress']).toBe(false)
    expect(nightlyAreas.map(({ area }) => area).toSorted()).toEqual([
      'cloudflare-worker',
      'lambdas',
      'static',
      'tooling',
    ])
    for (const { area, caller } of nightlyAreas) {
      expect(caller?.uses).toBe(`./.github/workflows/${area}.yml`)
    }
    for (const area of mainTestsAreas) expect(Object.hasOwn(nightly.jobs ?? {}, area)).toBe(false)
  })

  // The backend and web suites run in full on every push to main, never from a pull request or
  // merge group; nothing there uses secrets and every suite has its own queueing group.
  it('runs every full backend and web suite from main-tests on push to main', () => {
    // Main keeps the plain group name; another branch's dispatch gets its own, so it never
    // replaces a pending main run.
    const groupOf = (id: string) =>
      `\${{ github.ref == 'refs/heads/main' && 'main-tests-${id}' || format('main-tests-${id}-{0}', github.ref) }}`
    expect(Object.keys(mainTests.on ?? {}).toSorted()).toEqual(['push', 'workflow_dispatch'])
    expect(mainTests.on?.push).toEqual({ branches: ['main'] })
    // Prepares run one at a time, so the database suites behind them are released one run at a time.
    expect(mainTests.jobs?.['prepare-postgres']?.concurrency).toEqual({
      group: groupOf('prepare-postgres'),
      'cancel-in-progress': false,
    })
    const gates = Object.entries(mainTests.jobs ?? {}).filter(([id]) => id.endsWith('-deploy-gate'))
    const jobs = Object.entries(mainTests.jobs ?? {}).filter(
      ([id]) => !['plan', 'prepare-postgres'].includes(id) && !id.endsWith('-deploy-gate'),
    )
    expect(jobs.map(([id]) => id).toSorted()).toEqual([
      'backend-modules',
      'backend-smoke',
      'backend-unit',
      'cloudflare-worker',
      'explain-analyze',
      'lambdas',
      'playwright',
      'postgres-schema',
      'storybook',
      'web-api',
      'web-integration',
      'web-vitest',
    ])
    // Each area's staging deploy waits for exactly that area's suites. Docs Publish and Sync Articles
    // have no suite and gate on the whole run.
    expect(Object.fromEntries(gates.map(([id, job]) => [id, needsOf(job).toSorted()]))).toEqual({
      'backend-deploy-gate': [
        'backend-modules',
        'backend-smoke',
        'backend-unit',
        'explain-analyze',
        'postgres-schema',
      ],
      'cloudflare-worker-deploy-gate': ['cloudflare-worker'],
      'lambdas-deploy-gate': ['lambdas'],
      'storybook-deploy-gate': ['storybook'],
      'web-deploy-gate': ['playwright', 'web-api', 'web-integration', 'web-vitest'],
    })
    // A gate has no `if`: a failed, cancelled or skipped suite must leave it skipped.
    for (const [, job] of gates) expect(job.if).toBeUndefined()
    for (const [id, job] of jobs) {
      expect([id, job.concurrency, job.secrets, job.with?.['publish_coverage'] ?? false]).toEqual([
        id,
        { group: groupOf(id), 'cancel-in-progress': false },
        undefined,
        false,
      ])
    }
  })

  // A reusable workflow's secrets and permissions are capped by its caller, so a gap here fails
  // only the nightly run; the live topology check also rejects any grant beyond what it needs.
  it.each(nightlyAreas)(
    'passes $area exactly the secrets and permissions it needs',
    ({ area, caller, workflow, fullWorkflow }) => {
      const secrets = Object.keys(workflow.on?.workflow_call?.secrets ?? {}).filter(
        secret => !(area === 'web' && secret === 'SENTRY_AUTH_TOKEN'),
      )
      const required: Record<string, string> = {}
      // The cancel jobs' `actions: write` counts: the nightly caller must allow it.
      for (const job of Object.values(fullWorkflow.jobs ?? {})) {
        for (const [scope, level] of Object.entries(job.permissions ?? {})) {
          if (required[scope] !== 'write') required[scope] = level
        }
      }

      expect(caller?.secrets ?? {}).toEqual(
        Object.fromEntries(secrets.map(secret => [secret, `\${{ secrets.${secret} }}`])),
      )
      expect(Object.hasOwn(caller?.secrets ?? {}, 'SENTRY_AUTH_TOKEN')).toBe(false)
      expect(caller?.permissions ?? {}).toEqual(required)
    },
  )

  // A trigger-level `paths:` filter would leave a skipped area's required check pending forever,
  // and draft transitions must not start runs.
  it.each(areas)('triggers $area on every pull request and merge group', ({ area, workflow }) => {
    // Static runs on pull requests through backend-web.yml, so a Static run of its own would report
    // the required `static` check twice. Its pull_request trigger matches no base branch and exists
    // only for no-mistakes' tsconfig-gate-coverage.
    const pullRequest = area !== 'static'
    expect(Object.keys(workflow.on ?? {}).toSorted()).toEqual([
      'merge_group',
      'pull_request',
      ...(!mainTestsAreas.has(area) ? ['workflow_call'] : []),
      'workflow_dispatch',
    ])
    expect(workflow.on?.pull_request).toEqual(
      pullRequest
        ? { types: ['opened', 'synchronize', 'reopened'] }
        : { branches: ['never-a-base-branch'] },
    )
    expect(workflow.on?.merge_group).toEqual({ types: ['checks_requested'] })
    expect(workflow.permissions).toEqual({})
  })

  // Under workflow_call, github.workflow names the caller, so every nightly call would share it.
  it.each(areas)('gives $area a literal concurrency prefix', ({ area, workflow }) => {
    expect(workflow.concurrency).toEqual({
      group: `${mainTestsAreas.has(area) ? 'backend-web' : area}-\${{ github.event_name }}-\${{ github.event.pull_request.number || github.sha }}`,
      'cancel-in-progress': "${{ github.event_name == 'pull_request' }}",
    })
  })

  it('limits native smoke builds to the entry’s infrastructure and workflow changes', () => {
    expect(backendWeb.jobs?.['backend-smoke']?.with?.validate_native_images).toBe(
      "${{ needs.changes.outputs.build-backend-infra == 'true' || needs.changes.outputs.entry-workflow-action-changes == 'true' }}",
    )
  })

  it('starts the expensive suites after static analysis on pull requests only', () => {
    const jobs = backendWeb.jobs ?? {}
    const waiting = Object.keys(jobs).filter(id => needsOf(jobs[id]!).includes('static-analysis'))
    // The gates and the coverage fan-ins also wait for it so a failed analysis is never masked.
    expect(waiting.toSorted()).toEqual(
      [
        ...staticAnalysisGated,
        'backend',
        'coverage',
        'static-gate',
        'web',
        'web-coverage',
      ].toSorted(),
    )
    for (const id of staticAnalysisGated) {
      expect(jobs[id]!.if).toContain(
        "(github.event_name != 'pull_request' || needs.static-analysis.result == 'success')",
      )
    }
    expect(jobs['static-analysis']).toEqual({
      if: "github.event_name == 'pull_request'",
      uses: './.github/workflows/static-code-analysis.yml',
      permissions: { contents: 'read', issues: 'read' },
    })
    // The one `static` check per event: this job on pull requests, the Static workflow elsewhere.
    expect(jobs['static-gate']?.name).toBe(
      "${{ github.event_name == 'pull_request' && 'static' || 'static (pull requests only)' }}",
    )
    expect(jobs['static-gate']?.if).toBe(
      "${{ github.event_name == 'pull_request' && !cancelled() }}",
    )
    expect(needsOf(jobs['static-gate']!)).toEqual(['static-analysis'])
  })

  it('keeps image-only static builds from enabling web suites', () => {
    const nonSuites = new Set(['validate-web-images', 'publish-web-images', 'web-coverage', 'web'])
    for (const [id, job] of Object.entries(backendWeb.jobs!)) {
      const needs = needsOf(job)
      if (!needs.includes('static-web') || nonSuites.has(id)) continue
      expect(needs).toContain('changes')
      expect(job.if).toContain("needs.changes.outputs.area-web == 'true'")
    }
  })

  it.each(selectedAreas)('orders $area as changes, static, suites', ({ area, workflow }) => {
    const jobs = workflow.jobs ?? {}
    const selected = `needs.changes.outputs.area-${area} == 'true'`
    const staticJobs = Object.keys(jobs).filter(id => id === `static-${area}`)
    const preparationJobs = preparations[area] ?? []
    const suites = Object.keys(jobs).filter(
      id =>
        ![
          area,
          'changes',
          'plan',
          'coverage',
          'web-coverage',
          'static-analysis',
          'static-gate',
          ...staticJobs,
          ...preparationJobs,
        ].includes(id),
    )
    const parallel = parallelStaticAreas.has(area)
    const suiteShape = (id: string) => {
      const needs = needsOf(jobs[id]!)
      const selects = jobs[id]!.if?.includes(selected) ?? false
      return {
        id,
        // A suite waits only for area selection, static checks, and declared setup jobs.
        waitsOnSelectionAndSetupOnly: needs.every(
          need =>
            ['changes', 'plan'].includes(need) ||
            (need === 'static-analysis' && staticAnalysisGated.has(id)) ||
            (staticJobs.includes(need) && (!parallel || staticGatedImageJobs.has(id))) ||
            preparationJobs.includes(need),
        ),
        // The area static checks gate it, or in a parallel-static area it selects the area itself
        // or waits for a setup job that does; without static checks, it selects the area itself.
        gated: parallel
          ? selects ||
            preparationJobs.some(job => needs.includes(job)) ||
            (staticGatedImageJobs.has(id) && staticJobs.every(job => needs.includes(job)))
          : staticJobs.length > 0
            ? staticJobs.every(job => needs.includes(job))
            : selects,
      }
    }

    expect(jobs.changes?.uses).toBe(detectChanges)
    const staticCondition = mainTestsAreas.has(area)
      ? `${selected} || (github.event_name == 'merge_group' &&
  (needs.changes.outputs.workflow-action-changes == 'true' || needs.changes.outputs.build-${area} == 'true'))`
      : selected
    expect(staticJobs.map(id => ({ id, needs: needsOf(jobs[id]!), if: jobs[id]!.if }))).toEqual(
      staticJobs.map(id => ({ id, needs: ['changes'], if: staticCondition })),
    )
    expect(suites.map(suiteShape)).toEqual(
      suites.map(id => ({ id, waitsOnSelectionAndSetupOnly: true, gated: true })),
    )
  })

  // no-mistakes' tsconfig-gate-coverage counts the repository typechecks only through a root that
  // reaches them provably, and a `needs:` on the reusable changes job defeats that.
  it('calls static analysis with no needs and no if', () => {
    const jobs = areas.find(({ area }) => area === 'static')!.workflow.jobs ?? {}
    const analysis = jobs['static-code-analysis']!

    expect(analysis.uses).toBe('./.github/workflows/static-code-analysis.yml')
    expect(needsOf(analysis)).toEqual([])
    expect(analysis.if).toBeUndefined()
  })

  // The gate is the required check: named after the area, always running, and fed every job
  // except non-blocking jobs.
  it.each(areas)('gates $area on every blocking job', ({ area, workflow }) => {
    const jobs = workflow.jobs ?? {}
    const gate = jobs[area]!
    const gateStep = gate.steps?.find(step => step.uses?.startsWith(resultGateAction))
    const results = JSON.parse(String(gateStep?.with?.results)) as Record<string, unknown>
    const expected = Object.keys(jobs).filter(
      id => id !== area && id !== 'plan' && !(nonBlockingJobs[area] ?? []).includes(id),
    )
    expect(gate.name).toBe(area)
    // A cancelled merge-group run still evaluates its gate, which fails on the real failed job
    // (merge-group-self-cancel.test.mts).
    expect(gate.if).toBe("${{ !cancelled() || github.event_name == 'merge_group' }}")
    expect(needsOf(gate).toSorted()).toEqual(expected.toSorted())
    expect(Object.keys(results).toSorted()).toEqual(expected.toSorted())
  })
})
