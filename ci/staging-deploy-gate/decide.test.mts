import { describe, expect, it } from 'vitest'

import { decideArea, markerDescription, type GitHubReads, type Run } from './decide.mts'

// Commits are numbered in main order; a smaller number is an ancestor of a larger one.
const sha = (n: number) => String(n).padStart(40, '0')
const run = (id: number, commit: number, conclusion: string | null = 'success'): Run => ({
  id: String(id),
  attempt: '1',
  headSha: sha(commit),
  status: conclusion === null ? 'in_progress' : 'completed',
  conclusion,
})

type World = {
  tests?: Run[]
  publish?: Run[]
  /** run id to job conclusions */
  jobs?: Record<string, Record<string, string>>
  dispatched?: string[]
}

// A successful Main tests run after the gates existed passed every gate.
function postRolloutGates(world: World, id: string): Record<string, string> {
  const passed = (world.tests ?? []).some(r => r.id === id && r.conclusion === 'success')
  return passed
    ? Object.fromEntries(
        ['backend', 'web', 'cloudflare-worker', 'lambdas'].map(area => [
          `${area}-deploy-gate`,
          'success',
        ]),
      )
    : {}
}

function reads(world: World): GitHubReads {
  return {
    runs: file => (file === 'main-tests.yml' ? (world.tests ?? []) : (world.publish ?? [])),
    jobs: id => new Map(Object.entries(world.jobs?.[id] ?? postRolloutGates(world, id))),
    isAncestorOrSame: (base, head) => Number(base) <= Number(head),
    dispatched: (_area, r) => (world.dispatched ?? []).includes(markerDescription(r)),
  }
}

const intent = (backend: boolean) => ({ 'backend-deploy-intent': backend ? 'success' : 'skipped' })

describe('staging deploy gate', () => {
  it('sends the publish run, not the tested revision, when tests passed on a later commit', () => {
    const decision = decideArea(
      'backend',
      reads({
        tests: [run(30, 3)],
        publish: [run(10, 1)],
        jobs: { '10': intent(true) },
      }),
    )
    expect(decision.deploy).toEqual({
      area: 'backend',
      event_type: 'vouchington-deploy-backend-v2',
      source_workflow: 'main-backend',
      revision: sha(1),
      run_id: '10',
      run_attempt: '1',
    })
  })

  it('does not strand a change whose own tests run was superseded', () => {
    // Commit 1 changed the backend and its Main tests run was cancelled; commit 2 passed.
    const decision = decideArea(
      'backend',
      reads({
        tests: [run(31, 2), run(30, 1, 'cancelled')],
        publish: [run(10, 1)],
        jobs: { '10': intent(true) },
      }),
    )
    expect(decision.deploy?.run_id).toBe('10')
  })

  it('reads the area gate of a run another area turned red', () => {
    const world: World = {
      tests: [run(30, 2, 'failure')],
      publish: [run(10, 1)],
      jobs: {
        '10': intent(true),
        '30': { 'backend-deploy-gate': 'success', 'web-deploy-gate': 'skipped' },
      },
    }
    expect(decideArea('backend', reads(world)).deploy?.run_id).toBe('10')
    expect(decideArea('web', reads(world)).deploy).toBeUndefined()
  })

  it('holds a red area back until a run passes it', () => {
    const red = run(30, 2, 'failure')
    const world: World = {
      tests: [red],
      publish: [run(11, 2), run(10, 1)],
      jobs: { '10': intent(true), '11': intent(true), '30': { 'backend-deploy-gate': 'skipped' } },
    }
    expect(decideArea('backend', reads(world)).deploy).toBeUndefined()
    // A later commit that passes releases the newest publish run at or before it.
    const fixed = decideArea('backend', reads({ ...world, tests: [run(31, 3), red] }))
    expect(fixed.deploy?.run_id).toBe('11')
  })

  it('deploys the older tested publish run while a newer commit is still red', () => {
    const decision = decideArea(
      'backend',
      reads({
        tests: [run(31, 2, 'failure'), run(30, 1)],
        publish: [run(11, 2), run(10, 1)],
        jobs: { '10': intent(true), '31': { 'backend-deploy-gate': 'skipped' } },
      }),
    )
    expect(decision.deploy?.run_id).toBe('10')
  })

  it('does nothing when no Main tests run has passed the area', () => {
    const decision = decideArea(
      'lambdas',
      reads({ tests: [run(30, 2, 'cancelled')], publish: [run(10, 1)] }),
    )
    expect(decision.deploy).toBeUndefined()
  })

  it('does not send a publish run that is newer than the tested revision', () => {
    const decision = decideArea(
      'cloudflare-worker',
      reads({ tests: [run(30, 2)], publish: [run(11, 3), run(10, 1)] }),
    )
    expect(decision.deploy?.run_id).toBe('10')
  })

  it('waits for a publish run that is still running or failed, and never falls back', () => {
    for (const newest of [run(11, 2, null), run(11, 2, 'failure'), run(11, 2, 'cancelled')]) {
      const decision = decideArea(
        'lambdas',
        reads({ tests: [run(30, 2)], publish: [newest, run(10, 1)] }),
      )
      expect(decision.deploy).toBeUndefined()
    }
  })

  it('steps past a successful publish run that changed no deployable input', () => {
    const decision = decideArea(
      'web',
      reads({
        tests: [run(30, 3)],
        publish: [run(11, 2), run(10, 1)],
        jobs: {
          '11': { 'web-deploy-intent': 'skipped' },
          '10': { 'web-deploy-intent': 'success' },
        },
      }),
    )
    expect(decision.deploy?.run_id).toBe('10')
  })

  it('sends nothing when no publish run is deployable', () => {
    const decision = decideArea(
      'web',
      reads({
        tests: [run(30, 3)],
        publish: [run(10, 1)],
        jobs: { '10': { 'web-deploy-intent': 'skipped' } },
      }),
    )
    expect(decision.deploy).toBeUndefined()
  })

  it('sends a run attempt once', () => {
    const world: World = {
      tests: [run(30, 2)],
      publish: [run(10, 1)],
      jobs: { '10': intent(true) },
    }
    expect(decideArea('backend', reads(world)).deploy).toBeDefined()
    const again = decideArea(
      'backend',
      reads({ ...world, dispatched: [markerDescription(run(10, 1))] }),
    )
    expect(again.deploy).toBeUndefined()
  })

  it('does not count a Main tests run from before the gates existed', () => {
    const preRollout = run(30, 2)
    const decision = decideArea(
      'lambdas',
      reads({
        tests: [preRollout],
        publish: [run(10, 1)],
        jobs: { '30': { 'web-deploy-gate': 'success' } },
      }),
    )
    expect(decision.deploy).toBeUndefined()
  })

  it('ignores a Main tests run that has not completed', () => {
    const decision = decideArea(
      'lambdas',
      reads({ tests: [run(31, 3, null), run(30, 2)], publish: [run(10, 1)] }),
    )
    expect(decision.deploy?.run_id).toBe('10')
  })
})
