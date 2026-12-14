import { describe, expect, it } from 'vitest'
import type { ExplainResult } from '@vouchington/explain-plan'
import { registerScenarioContract } from './plan-expectations.mts'
import { assertRequiredPlanShape } from './plan-gates.mts'
import { gatedRelationReads } from './statistics-sample-guard.mts'

const relation = 'oauth_access_tokens'
const index = 'idx_oauth_access_tokens__grant'
const id = 'account-oauth-grants-at-cap'

function capture(
  probeNode: Record<string, unknown>,
  extraTopNode?: Record<string, unknown>,
): ExplainResult {
  const plans: Record<string, unknown>[] = [probeNode]
  if (extraTopNode) plans.push(extraTopNode)
  return {
    name: id,
    scenario_id: id,
    query_text: id,
    plan: {
      Plan: {
        'Node Type': 'Limit',
        'Actual Rows': 100,
        'Actual Loops': 1,
        Plans: [{ 'Node Type': 'Nested Loop', 'Join Type': 'Left', Plans: plans }],
      },
    },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

describe('limited probe reads', () => {
  it('requires a single ordered index probe directly under Limit with no Sort or Filter', () => {
    registerScenarioContract(id, {
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 303 },
        { kind: 'boundedIndexRead', relation, index, keys: ['grant_id'], limitedProbe: true },
      ],
    })
    const scan = {
      'Node Type': 'Index Only Scan',
      'Relation Name': relation,
      'Parent Relationship': 'Outer',
      'Index Name': index,
      'Index Cond': '((grant_id = oauth_grant.id) AND (last_used_at IS NOT NULL))',
      'Actual Rows': 1,
      'Actual Loops': 101,
    }
    const limitProbe = {
      'Node Type': 'Limit',
      'Parent Relationship': 'Inner',
      'Actual Rows': 1,
      'Actual Loops': 101,
      Plans: [scan],
    }

    expect(gatedRelationReads(capture(limitProbe))).toEqual([])
    expect(() => assertRequiredPlanShape(capture(limitProbe))).not.toThrow()

    const outerSort = {
      ...capture(limitProbe),
      plan: {
        Plan: {
          'Node Type': 'Limit',
          'Actual Rows': 100,
          'Actual Loops': 1,
          Plans: [
            {
              'Node Type': 'Sort',
              Plans: [{ 'Node Type': 'Nested Loop', 'Join Type': 'Left', Plans: [limitProbe] }],
            },
          ],
        },
      },
    }
    expect(gatedRelationReads(outerSort)).toEqual([])

    const aggregate = { ...limitProbe, 'Node Type': 'Aggregate' }
    expect(() => gatedRelationReads(capture(aggregate))).toThrow(index)

    const sorted = {
      ...limitProbe,
      Plans: [{ 'Node Type': 'Sort', 'Parent Relationship': 'Outer', Plans: [scan] }],
    }
    expect(() => gatedRelationReads(capture(sorted))).toThrow(index)

    const filtered = {
      ...limitProbe,
      Plans: [{ ...scan, Filter: '(last_used_at IS NOT NULL)' }],
    }
    expect(() => gatedRelationReads(capture(filtered))).toThrow(index)

    const wrongIndex = {
      ...limitProbe,
      Plans: [{ ...scan, 'Index Name': 'oauth_access_tokens_pkey' }],
    }
    expect(() => gatedRelationReads(capture(wrongIndex))).toThrow(index)

    const unconstrained = {
      ...limitProbe,
      Plans: [{ ...scan, 'Index Cond': '(last_used_at IS NOT NULL)' }],
    }
    expect(() => gatedRelationReads(capture(unconstrained))).toThrow(index)

    const secondProbe = { ...scan, 'Actual Loops': 1 }
    expect(() => gatedRelationReads(capture(limitProbe, secondProbe))).toThrow(index)

    const overCap = { ...limitProbe, Plans: [{ ...scan, 'Actual Rows': 4 }] }
    expect(() => assertRequiredPlanShape(capture(overCap))).toThrow(
      'processed 404 rows from oauth_access_tokens',
    )
  })
})
