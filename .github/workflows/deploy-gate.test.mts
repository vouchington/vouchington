import { afterEach, describe, expect, it } from 'vitest'

import { cleanFixtures, run } from './deploy-gate/test-fixture.mts'

const gated = (conclusion: string, attempt = 1) => ({
  name: 'x-deploy-gate',
  run_attempt: attempt,
  conclusion,
})
const passing = { gateJobs: [gated('success')] }
const intentAttempt = (conclusion: string, completed_at = '2026-11-20T10:00:00Z') => ({
  conclusion,
  completed_at,
})

describe('deploy gate decision', () => {
  afterEach(cleanFixtures)

  it.each(['gh: Server Error (HTTP 502)', 'gh: HTTP 502'])(
    'discards failed pages before retrying %s',
    error => {
      expect(run(passing, { FAIL_FIRST: error }).proceed).toBe('true')
    },
  )

  it.each(['gh: HTTP 403', 'gh: Forbidden (HTTP 403)', 'malformed'])(
    'fails without retrying a gate response of %s',
    error => {
      expect(() => run(passing, { FAIL_FIRST: error })).toThrow(
        error === 'malformed' ? /parse error/ : error,
      )
    },
  )

  it('skips when the newest attempt of the gate job did not succeed', () => {
    expect(run({ gateJobs: [gated('success', 1), gated('skipped', 2)] }).proceed).toBe('false')
    expect(run({ gateJobs: [] }).proceed).toBe('false')
  })

  it('gates on the whole run conclusion when the route has no gate job', () => {
    expect(run({}, { GATE_JOB: '', TESTS_CONCLUSION: 'success' }).proceed).toBe('true')
    expect(run({}, { GATE_JOB: '', TESTS_CONCLUSION: 'failure' }).proceed).toBe('false')
  })

  it('uses the newest valid artifact run as the baseline and needs ahead of it', () => {
    const fixture = { ...passing, artifacts: [{ run: 80, sha: 'deployed' }] }
    expect(run({ ...fixture, compare: 'ahead' })).toMatchObject({
      proceed: 'true',
      base: 'deployed',
    })
    for (const compare of ['identical', 'behind', 'diverged']) {
      expect(run({ ...fixture, compare })).toMatchObject({ proceed: 'false', base: 'deployed' })
    }
  })

  it('skips artifacts that are expired, off main, or from another workflow or event', () => {
    const artifacts = [
      { run: 90, sha: 'expired', expired: true },
      { run: 89, sha: 'branch', branch: 'topic' },
      { run: 88, sha: 'other-workflow', path: '.github/workflows/main-y.yml' },
      { run: 87, sha: 'push-event', event: 'push' },
      { run: 80, sha: 'deployed' },
    ]
    expect(run({ ...passing, artifacts })).toMatchObject({ proceed: 'true', base: 'deployed' })
  })

  it('skips artifacts whose run did not finish successfully', () => {
    const artifacts = [
      { run: 90, sha: 'failed-after-intent', conclusion: 'failure' },
      { run: 89, sha: 'in-progress', status: 'in_progress', conclusion: 'null' },
      { run: 80, sha: 'deployed' },
    ]
    expect(run({ ...passing, artifacts })).toMatchObject({ proceed: 'true', base: 'deployed' })
    expect(run({ ...passing, artifacts: artifacts.slice(0, 2), earlierRuns: [] })).toMatchObject({
      proceed: 'true',
      base: '',
    })
  })

  it('excludes only the current run from the fallback, so a re-run of an old run sees newer runs', () => {
    const earlierRuns = [
      { id: 200, head_sha: 'newer', intent: [intentAttempt('success')] },
      { id: 100, head_sha: 'self', intent: [intentAttempt('success')] },
    ]
    const result = run({ ...passing, earlierRuns, compare: 'behind' })
    expect(result).toMatchObject({ proceed: 'false', base: '' })
    expect(result['compared']).toContain('compare/newer...tested')
  })

  it('compares against the last successful intent despite newer declined runs', () => {
    const declined = [6, 5, 4, 3, 2, 1].map(n => ({
      id: 300 + n,
      head_sha: `declined-${n}`,
      intent: n % 2 ? [intentAttempt('skipped')] : undefined,
    }))
    const earlierRuns = [
      ...declined,
      { id: 200, head_sha: 'real-deploy', intent: [intentAttempt('success')] },
      {
        id: 150,
        head_sha: 'older-deploy',
        intent: [intentAttempt('success', '2026-11-20T09:00:00Z')],
      },
    ]
    const compareBy = { 'real-deploy': 'behind' }
    const result = run({ ...passing, earlierRuns, compareBy })
    expect(result).toMatchObject({ proceed: 'false', base: '' })
    expect(result['compared']).toBe('repos/o/r/compare/real-deploy...tested')
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run({ ...passing, earlierRuns, compareBy }, recheck)).toMatchObject({ status: 1 })
    expect(run({ ...passing, earlierRuns })).toMatchObject({ proceed: 'true', base: '' })
  })

  it('blocks rollback when an older run recorded the last successful intent on a rerun', () => {
    const fixture = {
      ...passing,
      earlierRuns: [
        {
          id: 300,
          head_sha: 'commit-a',
          updated_at: '2026-11-20T10:04:00Z',
          intent: [
            intentAttempt('success', '2026-11-20T10:01:00Z'),
            intentAttempt('failure', '2026-11-20T10:03:00Z'),
            intentAttempt('skipped', '2026-11-20T10:04:00Z'),
          ],
        },
        { id: 250, head_sha: 'declined', updated_at: '2026-11-20T10:00:30Z' },
        {
          id: 200,
          head_sha: 'commit-c',
          updated_at: '2026-11-20T10:02:00Z',
          intent: [
            intentAttempt('failure', '2026-11-20T10:00:00Z'),
            intentAttempt('success', '2026-11-20T10:02:00Z'),
          ],
        },
      ],
      compareBy: { 'commit-a': 'ahead', 'commit-c': 'behind' },
    }
    const env = { TESTED_SHA: 'commit-b' }
    expect(run(fixture, env)).toMatchObject({
      proceed: 'false',
      base: '',
      compared: 'repos/o/r/compare/commit-c...commit-b',
      intentRuns: ['300', '200'],
    })
    expect(run(fixture, { ...env, MODE: 'recheck' })).toMatchObject({
      status: 1,
      compared: 'repos/o/r/compare/commit-c...commit-b',
    })
  })

  it('skips declined runs at the tested commit when picking the no-intent baseline', () => {
    const earlierRuns = [
      { id: 300, head_sha: 'tested', intent: [intentAttempt('skipped')] },
      { id: 200, head_sha: 'declined-b' },
    ]
    const result = run({ ...passing, earlierRuns })
    expect(result).toMatchObject({ proceed: 'true', base: '' })
    expect(result['compared']).toBe('repos/o/r/compare/declined-b...tested')
    const only = run({ ...passing, earlierRuns: earlierRuns.slice(0, 1) })
    expect(only).toMatchObject({ proceed: 'true', base: '', compared: '' })
  })

  describe('with no successful intent in the fallback page', () => {
    const earlierRuns = Array.from({ length: 3 }, (_, i) => ({
      id: 1000 - i,
      head_sha: `declined-${i}`,
      updated_at: `2026-11-20T10:0${i}:00Z`,
      intent: [intentAttempt('skipped')],
    }))

    it('builds when the tested commit is ahead of the newest run', () => {
      const result = run({ ...passing, earlierRuns, compare: 'ahead' })
      expect(result).toMatchObject({ proceed: 'true', base: '' })
      expect(result['compared']).toBe(
        [0, 1, 2].map(n => `repos/o/r/compare/declined-${n}...tested`).join('\n'),
      )
    })

    it('declines when the tested commit is an ancestor of the newest run', () => {
      const result = run({ ...passing, earlierRuns, compare: 'behind' })
      expect(result).toMatchObject({ proceed: 'false', base: '' })
      expect(result['compared']).toBe('repos/o/r/compare/declined-0...tested')
      const recheck = { MODE: 'recheck', GATE_JOB: '' }
      expect(run({ earlierRuns, compare: 'behind' }, recheck)).toMatchObject({ status: 1 })
    })
  })

  it('skips a same-commit run that declined on a failed gate, so a passing retry deploys', () => {
    const earlierRuns = [
      { id: 300, head_sha: 'tested', intent: [intentAttempt('skipped')] },
      { id: 200, head_sha: 'deployed', intent: [intentAttempt('success')] },
    ]
    expect(run({ ...passing, earlierRuns })).toMatchObject({ proceed: 'true', base: '' })
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run({ earlierRuns }, recheck)).toMatchObject({ status: 0 })
  })

  it('declines a retry of a commit whose own run already recorded intent', () => {
    const earlierRuns = [{ id: 300, head_sha: 'tested', intent: [intentAttempt('success')] }]
    const fixture = { earlierRuns, compare: 'identical' }
    expect(run({ ...passing, ...fixture })).toMatchObject({ proceed: 'false', base: '' })
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run(fixture, recheck)).toMatchObject({ status: 1 })
  })

  it('counts a successful intent from any attempt as already deployed', () => {
    const earlierRuns = [
      { id: 300, head_sha: 'tested', intent: [intentAttempt('success'), intentAttempt('failure')] },
    ]
    const fixture = { earlierRuns, compare: 'identical' }
    expect(run({ ...passing, ...fixture })).toMatchObject({ proceed: 'false', base: '' })
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run(fixture, recheck)).toMatchObject({ status: 1 })
  })

  it('rechecks freshness: only an ahead commit may record intent', () => {
    const fixture = { artifacts: [{ run: 80, sha: 'deployed' }] }
    const recheck = { MODE: 'recheck', GATE_JOB: '' }
    expect(run({ ...fixture, compare: 'ahead' }, recheck)).toMatchObject({ status: 0 })
    for (const compare of ['identical', 'behind', 'diverged']) {
      const result = run({ ...fixture, compare }, recheck)
      expect(result).toMatchObject({ status: 1 })
      expect(result['stdout']).toContain('::error::')
    }
    expect(run({}, recheck)).toMatchObject({ status: 0 })
  })

  it('falls back to the newest earlier run for ancestry, with paths counted as changed', () => {
    const earlierRuns = [
      { id: 100, head_sha: 'self' },
      { id: 90, head_sha: 'earlier', intent: [intentAttempt('success')] },
    ]
    const fixture = { ...passing, artifacts: [{ run: 88, sha: 'x', event: 'push' }], earlierRuns }
    expect(run(fixture)).toMatchObject({ proceed: 'true', base: '' })
    expect(run({ ...fixture, compare: 'behind' })).toMatchObject({ proceed: 'false', base: '' })
  })

  it('builds when no earlier run of the workflow exists at all', () => {
    expect(run(passing)).toMatchObject({ proceed: 'true', base: '' })
  })
})
