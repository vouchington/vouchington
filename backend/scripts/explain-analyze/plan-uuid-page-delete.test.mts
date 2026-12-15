import { imageIdRead } from './plan-index-reads.mts'
import type { ExplainResult } from '@vouchington/explain-plan'
import { describe, expect, it } from 'vitest'
import { registerScenarioContract } from './plan-expectations.mts'
import { assertRequiredQueryNames } from './plan-uuid-page-delete.mts'
import { gatedRelationReads } from './statistics-sample-guard.mts'

const scenario = 'activitypub-follow-identity-constraints'
const relation = 'remote_actors'
const index = 'remote_actors_pkey'
const scan = {
  'Node Type': 'Index Scan',
  'Relation Name': relation,
  'Index Name': index,
  'Index Cond': '(id = $3)',
  'Actual Rows': 1,
  'Actual Loops': 1,
}

function capture(name: string, node: Record<string, unknown>): ExplainResult {
  return {
    name,
    scenario_id: scenario,
    query_text: `/* ${name} */`,
    plan_cache_mode: 'force_generic_plan',
    plan: { Plan: node },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

describe('named index lookups', () => {
  it('requires the named index probes in each mode and rejects sibling reads', () => {
    const lookupQueries = ['reserveRemoteFollowCycle', 'markRemoteFollowUndone'] as const
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 2 },
        { kind: 'boundedIndexRead', relation, index, keys: ['id'], lookupQueries },
      ],
    })
    const probes = lookupQueries.map(name => capture(name, scan))
    const empty = { 'Node Type': 'Result' }
    expect(gatedRelationReads(probes[0]!)).toEqual([])
    expect(gatedRelationReads(capture('readRemoteFollowCycle', empty))).toEqual([])
    expect(() => gatedRelationReads(capture('readRemoteFollowCycle', scan))).toThrow(
      'unexpectedly reads',
    )
    expect(() => gatedRelationReads(capture(lookupQueries[0], empty))).toThrow(index)
    expect(() =>
      gatedRelationReads(capture(lookupQueries[1], { ...scan, 'Index Cond': '(id > $3)' })),
    ).toThrow(index)
    assertRequiredQueryNames(scenario, probes, ['force_generic_plan'])
    expect(() =>
      assertRequiredQueryNames(scenario, probes.slice(0, 1), ['force_generic_plan']),
    ).toThrow(lookupQueries[1])
    expect(() => assertRequiredQueryNames(scenario, probes, ['force_custom_plan'])).toThrow(
      'force_custom_plan',
    )
  })
})

describe('keyed writes', () => {
  it('checks the conflict arbiter and every scan below an update target', () => {
    const name = 'installRemoteFollowCycle'
    const target = { 'Node Type': 'ModifyTable', 'Relation Name': relation }
    const insert = {
      ...target,
      Operation: 'Insert',
      'Conflict Arbiter Indexes': [index],
      Plans: [{ 'Node Type': 'Result' }],
    }
    const update = { ...target, Operation: 'Update', Plans: [scan] }
    function check(
      operation: 'Insert' | 'Update',
      node: Record<string, unknown>,
      nestedUpdate?: true,
    ) {
      return gatedRelationReads(capture(name, node), {
        expectations: [
          { kind: 'maxProcessedRows', relation, max: 4 },
          {
            kind: 'boundedIndexRead',
            relation,
            index,
            keys: ['id'],
            keyedWrite: { name, operation, nestedUpdate },
          },
        ],
      })
    }
    expect(check('Insert', insert)).toEqual([])
    expect(() => check('Insert', { ...insert, 'Conflict Arbiter Indexes': [] })).toThrow(index)
    expect(() => check('Insert', { ...insert, Plans: [scan] })).toThrow(index)
    expect(check('Update', update)).toEqual([])
    const nested = { 'Node Type': 'CTE Scan', Plans: [update] }
    expect(check('Update', nested, true)).toEqual([])
    expect(() => check('Update', nested)).toThrow('expected Update')
    expect(() =>
      check('Update', { ...nested, Plans: [update, { ...scan, 'Index Cond': '(id > $1)' }] }, true),
    ).toThrow(index)
    expect(() => check('Update', { ...update, Plans: [] })).toThrow(index)
    expect(() =>
      check('Update', { ...update, Plans: [scan, { ...scan, 'Index Cond': '(id > $1)' }] }),
    ).toThrow(index)
  })
})

describe('cutoff page deletes', () => {
  it('requires both a limited cutoff seek and a delete keyed by that page', () => {
    const page = { ...scan, 'Parent Relationship': 'Outer', 'Index Cond': '(id < $1)' }
    const lookup = { ...scan, 'Index Cond': '((id = ANY ((InitPlan 1).col1)) AND (id < $3))' }
    function check(source = page, deletion = lookup) {
      return gatedRelationReads(
        capture('deleteOldRuns', {
          'Node Type': 'ModifyTable',
          Operation: 'Delete',
          'Relation Name': relation,
          Plans: [
            { 'Node Type': 'Limit', 'Subplan Name': 'InitPlan 1', Plans: [source] },
            deletion,
          ],
        }),
        {
          expectations: [
            { kind: 'maxProcessedRows', relation, max: 6 },
            { kind: 'boundedIndexRead', relation, index, keys: ['id'], cutoffPage: 'delete' },
          ],
        },
      )
    }
    expect(check()).toEqual([])
    expect(() => check({ ...page, 'Index Cond': '(id > $1)' })).toThrow('limited exclusive seek')
    expect(() => check(page, scan)).toThrow('delete only the limited page')
  })
})

describe('image reads', () => {
  const cap = { kind: 'maxProcessedRows', relation: 'images', max: 4 } as const

  it('allows a single owner probe and rejects image reads below the insert', () => {
    const name = 'createImageUploadUrl'
    const owner = { ...scan, 'Relation Name': 'users', 'Index Name': 'users_pkey' }
    function check(...plans: Record<string, unknown>[]) {
      const insert = {
        'Node Type': 'ModifyTable',
        'Relation Name': 'images',
        Operation: 'Insert',
        Plans: plans,
      }
      return gatedRelationReads(capture(name, insert), {
        expectations: [cap, { ...imageIdRead, keyedWrite: { name, operation: 'InsertFromOwner' } }],
      })
    }
    expect(check(owner)).toEqual([])
    expect(() => check({ ...owner, 'Index Cond': '(id = ANY ($1))' })).toThrow('single owner')
    expect(() => check(owner, { ...scan, 'Relation Name': 'images' })).toThrow('single owner')
  })

  it('requires both window bounds on the ordered cleanup seek', () => {
    const cleanup = 'idx_images__recoverable_uploads'
    const upper = '(ROW(upload_staged_at, id) <= ROW($2, $3))'
    const after = '(ROW(upload_staged_at, id) > ROW($4, $5))'
    function check(...bounds: string[]) {
      const seek = {
        ...scan,
        'Relation Name': 'images',
        'Parent Relationship': 'Outer',
        'Index Name': cleanup,
        'Index Cond': `((upload_staged_at < $1) AND ${bounds.join(' AND ')})`,
      }
      return gatedRelationReads(
        capture('readUploadCleanupPage', { 'Node Type': 'Limit', Plans: [seek] }),
        {
          expectations: [
            cap,
            {
              ...imageIdRead,
              index: cleanup,
              keys: ['upload_staged_at', 'id'],
              cutoffPage: 'forward',
            },
          ],
        },
      )
    }
    expect(check(upper, after)).toEqual([])
    expect(() => check(upper)).toThrow(cleanup)
    expect(() => check(after)).toThrow(cleanup)
  })
})
