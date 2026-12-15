import { describe, expect, it } from 'vitest'
import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'
import { gatedRelationReads } from './statistics-sample-guard.mts'

const relation = 'user_sessions'
const active = {
  'Node Type': 'Index Only Scan',
  'Parent Relationship': 'Outer',
  'Relation Name': 'user_sessions__default',
  'Index Name': 'active_leaf',
  'Index Cond': '((user_id = $1) AND (expires_at > CURRENT_TIMESTAMP))',
}
const update = {
  'Node Type': 'Index Scan',
  'Relation Name': 'user_sessions__default',
  'Index Name': 'id_leaf',
  'Index Cond': '(id = ANY ((InitPlan 2).col1))',
}

function check(input: PlanNode, ...targets: PlanNode[]) {
  const name = 'revokeAllAuthenticatedSessions'
  const result: ExplainResult = {
    name,
    query_text: `/* ${name} */ UPDATE user_sessions`,
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
    plan: {
      Plan: {
        'Node Type': 'ModifyTable',
        Operation: 'Update',
        'Relation Name': relation,
        Plans: [
          { 'Node Type': 'Limit', 'Subplan Name': 'CTE active', Plans: [input] },
          {
            'Node Type': 'CTE Scan',
            'Parent Relationship': 'InitPlan',
            'CTE Name': 'active',
            'Subplan Name': 'InitPlan 2',
          },
          ...targets,
        ],
      },
    },
  }
  return gatedRelationReads(result, {
    expectations: [
      { kind: 'maxProcessedRows', relation, max: 3000 },
      {
        kind: 'boundedIndexRead',
        relation,
        index: 'active',
        indexLeaves: ['active_leaf'],
        keys: ['user_id'],
        keyedWrite: { name, operation: 'Update' },
        sessionPage: { source: 'active', updateLeaves: ['id_leaf'] },
      },
    ],
  })
}

describe('session page gates', () => {
  it('requires a limited active range and updates only its primary keys', () => {
    expect(check(active, update)).toEqual([])
    expect(() => check({ ...active, 'Index Cond': '(user_id = $1)' }, update)).toThrow(
      /limited active session range/u,
    )
    expect(() => check({ ...active, Filter: '(device_id = $2)' }, update)).toThrow(
      /limited active session range/u,
    )
    expect(() =>
      check({ 'Node Type': 'Sort', 'Parent Relationship': 'Outer', Plans: [active] }, update),
    ).toThrow(/limited active session range/u)
    expect(() => check(active)).toThrow(/primary key probes/u)
    expect(() =>
      check(active, { ...update, 'Index Cond': '(id = ANY ((InitPlan 3).col1))' }),
    ).toThrow(/primary key probes/u)
    expect(() => check(active, update, { ...active })).toThrow(/primary key probes/u)
  })
})
