import { hackerNewsTotalsDelete } from './hacker-news-totals-delete.mts'
import { imageIdRead } from './plan-index-reads.mts'
import type { ExplainResult } from '@vouchington/explain-plan'
import { describe, expect, it } from 'vitest'
import { registerScenarioContract } from './plan-expectations.mts'
import { assertRequiredPlanShape } from './plan-gates.mts'
import { assertRequiredQueryNames, assertUuidPageDelete } from './plan-uuid-page-delete.mts'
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

describe('uuidRangePage boundedIndexRead', () => {
  const recScenario = 'copyright-unreviewed-email-output-page'
  const recRelation = 'copyright_notice_email_intake_recommendation_identities'
  const recIndex = 'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__unreviewed'

  registerScenarioContract(recScenario, {
    expectations: [
      { kind: 'maxProcessedRows', relation: recRelation, max: 500 },
      {
        kind: 'boundedIndexRead',
        relation: recRelation,
        index: recIndex,
        keys: ['id'],
        uuidRangePage: true,
      },
    ],
  })

  const makeRangeCapture = (plan: Record<string, unknown>): ExplainResult => ({
    name: `${recScenario}:force_custom_plan`,
    scenario_id: recScenario,
    query_text: '/* scanCopyrightUnreviewedEmailOutputs */',
    plan: { Plan: plan },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
    plan_cache_mode: 'force_custom_plan',
  })

  const rangeScan = (cond: string, filter?: string) => ({
    'Node Type': 'Index Only Scan',
    'Parent Relationship': 'Outer',
    'Relation Name': recRelation,
    'Index Name': recIndex,
    'Index Cond': cond,
    ...(filter !== undefined ? { Filter: filter } : {}),
    'Actual Rows': 500,
    'Actual Loops': 1,
  })

  it('accepts Limit over bounded > and < index scan and clears sample guard', () => {
    const result = makeRangeCapture({
      'Node Type': 'Limit',
      'Actual Rows': 500,
      'Actual Loops': 1,
      Plans: [rangeScan('((id > $1) AND (id < LEAST($2, $3)))')],
    })
    expect(() => assertRequiredPlanShape(result)).not.toThrow()
    expect(gatedRelationReads(result)).toEqual([])
  })

  it('rejects missing upper bound, Sort, or residual Filter', () => {
    const missingUpper = makeRangeCapture({
      'Node Type': 'Limit',
      'Actual Rows': 500,
      'Actual Loops': 1,
      Plans: [rangeScan('(id > $1)')],
    })
    expect(() => assertRequiredPlanShape(missingUpper)).toThrow('bounded on id (> and <)')

    const filtered = makeRangeCapture({
      'Node Type': 'Limit',
      'Actual Rows': 500,
      'Actual Loops': 1,
      Plans: [rangeScan('((id > $1) AND (id < $2))', '(is_retained_for_review = false)')],
    })
    expect(() => assertRequiredPlanShape(filtered)).toThrow('bounded on id (> and <)')

    const sorted = makeRangeCapture({
      'Node Type': 'Limit',
      'Actual Rows': 500,
      'Actual Loops': 1,
      Plans: [{ 'Node Type': 'Sort', Plans: [rangeScan('((id > $1) AND (id < $2))')] }],
    })
    expect(() => assertRequiredPlanShape(sorted)).toThrow('bounded on id (> and <)')
  })
})

describe('Hacker News totals deletion', () => {
  it('requires the totals delete to limit the supplied URL page before probing the primary key', () => {
    const { relation: totalsTable, index: primaryKey, deleteByUuidPage } = hackerNewsTotalsDelete
    const project = { 'Node Type': 'ProjectSet', Plans: [{ 'Node Type': 'Result' }] }
    const probe = {
      ...scan,
      'Relation Name': totalsTable,
      'Index Name': primaryKey,
      'Index Cond': '(url_id = ANY ((InitPlan 1).col1))',
    }
    function check(page: Record<string, unknown>) {
      const init = { ...page, 'Subplan Name': 'InitPlan 1' }
      const target = {
        'Node Type': 'ModifyTable',
        Operation: 'Delete',
        'Relation Name': totalsTable,
      }
      const result = {
        ...capture(deleteByUuidPage, { ...target, Plans: [init, probe] }),
        query_text: `/* ${deleteByUuidPage} */ DELETE FROM url_hacker_news_totals WHERE url_id = ANY(ARRAY(SELECT unnest($1::uuid[]) LIMIT $2))`,
      }
      assertUuidPageDelete(result, [target, init, probe], [target, probe], hackerNewsTotalsDelete)
    }
    expect(() => check({ 'Node Type': 'Limit', Plans: [project] })).not.toThrow()
    expect(() => check(project)).toThrow(primaryKey)
  })
})
