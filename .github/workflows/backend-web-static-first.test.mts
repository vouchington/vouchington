import { readFileSync } from 'node:fs'

import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'

type Job = { if?: string; name?: string; needs?: string | string[]; uses?: string }
type Workflow = { jobs?: Record<string, Job>; on?: Record<string, unknown> }

const read = (path: string): Workflow => load(readFileSync(path, 'utf8')) as Workflow
const backendWeb = read('.github/workflows/backend-web.yml')
const jobs = backendWeb.jobs ?? {}
const needsOf = (job: Job) => [job.needs ?? []].flat()
// The expensive suites and EXPLAIN planner. A job cannot `needs:` another workflow, so on pull requests Backend and Web
// calls the static analysis itself and these jobs wait for it.
const gatedJobs = [
  'explain-shard-selection',
  'storybook',
  'test-backend-unit',
  'test-explain-analyze',
  'test-playwright',
  'test-web',
  'test-web-api',
  'test-web-integration',
]

describe('static analysis first on pull requests', () => {
  it('makes the expensive suites and EXPLAIN planner wait for it on pull requests only', () => {
    const waiting = Object.keys(jobs).filter(id => needsOf(jobs[id]!).includes('static-analysis'))
    // The gates and coverage fan-ins also wait, so a failed analysis never leaves a green gate.
    expect(waiting.toSorted()).toEqual(
      [...gatedJobs, 'backend', 'coverage', 'static-gate', 'web', 'web-coverage'].toSorted(),
    )
    for (const id of gatedJobs) {
      expect(jobs[id]!.if).toContain(
        "(github.event_name != 'pull_request' || needs.static-analysis.result == 'success')",
      )
    }
    expect(jobs['static-analysis']).toEqual({
      if: "github.event_name == 'pull_request'",
      uses: './.github/workflows/static-code-analysis.yml',
      permissions: { contents: 'read', issues: 'read' },
    })
  })

  // Exactly one `static` check per event: static-gate on pull requests, the Static workflow on merge
  // groups. The Static workflow's pull_request trigger matches no base branch and stays only because
  // no-mistakes' tsconfig-gate-coverage counts typechecks through callers that declare one.
  it('reports the required static check once per pull request and merge group', () => {
    expect(jobs['static-gate']?.name).toBe(
      "${{ github.event_name == 'pull_request' && 'static' || 'static (pull requests only)' }}",
    )
    expect(jobs['static-gate']?.if).toBe(
      "${{ github.event_name == 'pull_request' && !cancelled() }}",
    )
    expect(needsOf(jobs['static-gate']!)).toEqual(['static-analysis'])
    const staticWorkflow = read('.github/workflows/static.yml')
    expect(staticWorkflow.jobs?.['static']?.name).toBe(
      (jobs['static-gate']?.name ?? '').match(/&& '(\w+)' \|\|/)?.[1],
    )
  })

  // no-mistakes' tsconfig-gate-coverage counts the repository typechecks only through a root that
  // reaches them provably, and a `needs:` on the reusable changes job defeats that.
  it('calls static analysis from the Static workflow with no needs and no if', () => {
    const analysis = read('.github/workflows/static.yml').jobs?.['static-code-analysis']
    expect(analysis?.uses).toBe('./.github/workflows/static-code-analysis.yml')
    expect(needsOf(analysis!)).toEqual([])
    expect(analysis?.if).toBeUndefined()
  })
})
