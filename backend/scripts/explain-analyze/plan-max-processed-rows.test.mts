import { describe, expect, it } from 'vitest'
import type { ExplainResult } from '@vouchington/explain-plan'
import { registerScenarioContract } from './plan-expectations.mts'
import { assertRequiredPlanShape } from './plan-gates.mts'
import { gatedRelationReads } from './statistics-sample-guard.mts'

const relation = 'user_roles'
const index = 'idx_user_roles__role_type_id'

function roleScan(condition: string) {
  return {
    'Node Type': 'Index Only Scan',
    'Relation Name': relation,
    'Parent Relationship': 'Outer',
    'Index Name': index,
    'Index Cond': condition,
    'Actual Rows': 2,
    'Actual Loops': 1,
  }
}

function capture(scenario: string, node: Record<string, unknown>): ExplainResult {
  return {
    name: scenario,
    scenario_id: scenario,
    query_text: scenario,
    plan: { Plan: { 'Node Type': 'Limit', 'Actual Rows': 2, 'Actual Loops': 1, Plans: [node] } },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

describe('critical alert role reads', () => {
  it('requires a limited index seek for each merged role and counts both toward the cap', () => {
    const scenario = 'critical-alert-recipients-continuation'
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 4 },
        {
          kind: 'boundedIndexRead',
          relation,
          index,
          keys: ['role_type_id'],
          mergedPage: { after: 'user_id', branches: 2 },
        },
      ],
    })
    const role = '(role_type_id = (InitPlan 3).col1)'
    const condition = `(${role} AND (user_id > (InitPlan 4).col1))`
    const first = roleScan(condition)
    const second = roleScan(condition)
    const branch = { 'Node Type': 'Limit', Plans: [second] }
    const result = capture(scenario, {
      'Node Type': 'Merge Append',
      Plans: [{ 'Node Type': 'Limit', Plans: [first] }, branch],
    })
    expect(gatedRelationReads(result)).toEqual([])
    second['Index Cond'] = role
    expect(() => gatedRelationReads(result)).toThrow('limited index seeks')
    second['Index Cond'] = condition
    branch['Node Type'] = 'Sort'
    expect(() => gatedRelationReads(result)).toThrow('limited index seeks')
    branch['Node Type'] = 'Limit'
    second['Actual Rows']++
    expect(() => assertRequiredPlanShape(result)).toThrow('processed 5 rows from user_roles')
  })

  it('checks both membership keys on either composite index', () => {
    const scenario = 'critical-alert-insert-fresh'
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 4 },
        {
          kind: 'boundedIndexRead',
          relation,
          index,
          alternateIndex: 'user_roles_pkey',
          keys: ['role_type_id', 'user_id'],
        },
      ],
    })
    const scan = roleScan('((role_type_id = (InitPlan 1).col1) AND (user_id = candidates.user_id))')
    const result = capture(scenario, scan)
    expect(gatedRelationReads(result)).toEqual([])
    scan['Index Name'] = 'user_roles_pkey'
    expect(gatedRelationReads(result)).toEqual([])
    scan['Index Cond'] = '(user_id = candidates.user_id)'
    expect(() => gatedRelationReads(result)).toThrow('role_type_id')
  })
})

describe('retention child deletes', () => {
  it('checks the locked URL array on the delete scan and rejects extra reads in sibling captures', () => {
    const scenario = 'hacker-news-retention-deletes-at-cap'
    const table = 'url_hacker_news_comments'
    const primary = 'url_hacker_news_comments_pkey'
    const query = 'deleteExpiredHackerNewsComments'
    registerScenarioContract(scenario, {
      allowEmptyResult: true,
      expectations: [
        { kind: 'maxProcessedRows', relation: table, max: 2 },
        {
          kind: 'boundedIndexRead',
          relation: table,
          index: primary,
          keys: ['url_id'],
          deleteByUuidPage: query,
        },
      ],
    })
    const init = { 'Node Type': 'Result', 'Subplan Name': 'InitPlan 1' }
    const scan = {
      'Node Type': 'Index Scan',
      'Relation Name': table,
      'Index Name': primary,
      'Index Cond': '(url_id = ANY ((InitPlan 1).col1))',
      'Actual Rows': 2,
      'Actual Loops': 1,
    }
    const plan = (...children: Record<string, unknown>[]) => ({
      ...capture(scenario, scan),
      query_text: `/* ${query} */ DELETE FROM url_hacker_news_comments WHERE url_id = ANY((SELECT $1::uuid[])::uuid[])`,
      plan: {
        Plan: {
          'Node Type': 'ModifyTable',
          Operation: 'Delete',
          'Relation Name': table,
          Plans: children,
        },
      },
    })
    const result = plan(init, scan)
    expect(gatedRelationReads(result)).toEqual([])
    expect(() => assertRequiredPlanShape(result)).not.toThrow()
    expect(() => gatedRelationReads(plan(init, { ...scan, 'Index Cond': undefined }))).toThrow(
      primary,
    )
    expect(() => gatedRelationReads(plan({ ...init, Plans: [roleScan('')] }, scan))).toThrow(
      primary,
    )
    expect(() => gatedRelationReads(plan(init, scan, scan))).toThrow(primary)
    expect(() => assertRequiredPlanShape(plan(init, { ...scan, 'Actual Rows': 3 }))).toThrow(
      'processed 3 rows',
    )
    expect(gatedRelationReads(capture(scenario, { 'Node Type': 'Result' }))).toEqual([])
    expect(() => gatedRelationReads(capture(scenario, scan))).toThrow(primary)
  })
})
