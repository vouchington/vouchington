import { afterEach, describe, expect, it } from 'vitest'

import { cleanFixtures, run } from './deploy-gate/test-fixture.mts'

const passing = { gateJobs: [{ name: 'x-deploy-gate', run_attempt: 1, conclusion: 'success' }] }
const intent = [{ conclusion: 'success', completed_at: '2026-11-20T10:00:00Z' }]
const recheck = { MODE: 'recheck', GATE_JOB: '' }

// A deploy run's head_sha is main's tip when the run started. `built` is what its title names.
describe('deploy gate baseline is the built commit', () => {
  afterEach(cleanFixtures)

  const artifacts = [{ run: 80, sha: 'tip', built: 'built' }]

  it('deploys a commit that the earlier run had as its head but never built', () => {
    const fixture = { artifacts, compareBy: { tip: 'identical' } }
    const env = { TESTED_SHA: 'tip' }
    expect(run({ ...passing, ...fixture }, env)).toMatchObject({
      proceed: 'true',
      base: 'built',
      compared: 'repos/o/r/compare/built...tip',
    })
    expect(run(fixture, { ...env, ...recheck })).toMatchObject({ status: 0 })
  })

  it('still declines a commit that is not ahead of the built commit', () => {
    const fixture = { artifacts, compareBy: { built: 'behind' } }
    expect(run({ ...passing, ...fixture })).toMatchObject({ proceed: 'false', base: 'built' })
    expect(run(fixture, recheck)).toMatchObject({ status: 1 })
  })

  it.each([
    'Docs Publish',
    'x deploy 0123abc',
    `x deploy ${'a'.repeat(39)}`,
    `x deploy ${'A'.repeat(40)}`,
    `x deploy ${'a'.repeat(40)} extra`,
    `x ${'a'.repeat(40)}`,
  ])('uses the run head, with paths counted as changed, for the title %j', title => {
    const fixture = { artifacts: [{ run: 80, sha: 'tip', title }] }
    expect(run({ ...passing, ...fixture })).toMatchObject({
      proceed: 'true',
      base: '',
      compared: 'repos/o/r/compare/tip...tested',
    })
    expect(run({ ...passing, ...fixture, compare: 'behind' })).toMatchObject({ proceed: 'false' })
    expect(run({ ...fixture, compare: 'identical' }, recheck)).toMatchObject({ status: 1 })
  })

  it('compares the last successful intent by its built commit', () => {
    const earlierRuns = [{ id: 200, head_sha: 'tip', built: 'built', intent }]
    const fixture = { earlierRuns, compareBy: { tip: 'identical' } }
    const env = { TESTED_SHA: 'tip' }
    expect(run({ ...passing, ...fixture }, env)).toMatchObject({
      proceed: 'true',
      compared: 'repos/o/r/compare/built...tip',
    })
    expect(run(fixture, { ...env, ...recheck })).toMatchObject({
      status: 0,
      compared: 'repos/o/r/compare/built...tip',
    })
  })

  it('requires a commit to be ahead of earlier built commits, not only the newest run', () => {
    // A re-run of an old Main tests run is the newest run but built an old commit.
    const earlierRuns = [
      { id: 300, head_sha: 'tip', built: 'old' },
      { id: 200, head_sha: 'tip', built: 'deployed' },
    ]
    const fixture = { earlierRuns, compareBy: { deployed: 'behind' } }
    expect(run({ ...passing, ...fixture })).toMatchObject({ proceed: 'false', base: '' })
    expect(run(fixture, recheck)).toMatchObject({ status: 1 })
    expect(run({ ...passing, earlierRuns })).toMatchObject({ proceed: 'true', base: '' })
  })

  it('compares at most 10 different built commits, never the tested one', () => {
    const builtCommits = ['tested', 'c0', ...Array.from({ length: 12 }, (_, i) => `c${i}`)]
    const earlierRuns = builtCommits.map((built, i) => ({ id: 500 - i, head_sha: 'tip', built }))
    const result = run({ ...passing, earlierRuns })
    expect(result['compared']).toBe(
      Array.from({ length: 10 }, (_, i) => `repos/o/r/compare/c${i}...tested`).join('\n'),
    )
  })
})
