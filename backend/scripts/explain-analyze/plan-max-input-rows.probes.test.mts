import type { ExplainResult } from '@vouchington/explain-plan'
import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadGates() {
  vi.resetModules()
  const gates = await import('./plan-gates.mts')
  const expectations = await import('./plan-expectations.mts')
  return { ...gates, ...expectations }
}

function result(scenarioId: string, node: Record<string, unknown>): ExplainResult {
  return {
    name: 'capturedQuery',
    scenario_id: scenarioId,
    query_text: '',
    plan: { Plan: { 'Node Type': 'Result', 'Actual Rows': 1, 'Actual Loops': 1, Plans: [node] } },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

const scenario = 'post-metrics-batch'
const scan = {
  'Node Type': 'Index Scan',
  'Relation Name': 'posts__default',
  'Index Name': 'posts_pkey',
  'Actual Rows': 1,
  'Actual Loops': 1,
}
const sortOf = (inputRows: number) => ({
  'Node Type': 'Sort',
  'Actual Rows': inputRows,
  'Actual Loops': 1,
  Plans: [
    {
      'Node Type': 'Seq Scan',
      'Parent Relationship': 'Outer',
      'Actual Rows': inputRows,
      'Actual Loops': 1,
    },
  ],
})

// A Sort inside a filter subplan of the indexed scan, as a merge-joined suspension check plans it.
const sortInSubplan = (inputRows: number) => ({
  'Node Type': 'Limit',
  'Actual Rows': 1,
  'Actual Loops': 1,
  Plans: [{ ...scan, Plans: [{ ...sortOf(inputRows), 'Parent Relationship': 'SubPlan' }] }],
})
const sortOnWalk = (inputRows: number) => ({
  'Node Type': 'Limit',
  'Actual Rows': 1,
  'Actual Loops': 1,
  Plans: [
    {
      ...sortOf(inputRows),
      Plans: [{ ...scan, 'Actual Rows': inputRows, 'Parent Relationship': 'Outer' }],
    },
  ],
})

describe('usesIndexes noSort', () => {
  afterEach(() => {
    vi.resetModules()
  })

  async function gate(extra: Record<string, unknown> = {}) {
    const loaded = await loadGates()
    loaded.registerScenarioContract(scenario, {
      expectations: [
        { kind: 'usesIndexes', indexes: ['posts_pkey'], noSort: true, ...extra } as never,
      ],
    })
    return loaded.assertRequiredPlanShape
  }

  it('passes a small Sort, in a subplan or on the walk, and an empty one', async () => {
    const assertShape = await gate()
    expect(() => assertShape(result(scenario, sortInSubplan(15)))).not.toThrow()
    expect(() => assertShape(result(scenario, sortOnWalk(50)))).not.toThrow()
    expect(() => assertShape(result(scenario, sortInSubplan(0)))).not.toThrow()
  })

  it('fails a Sort of more rows than the default bound, wherever it sits', async () => {
    const assertShape = await gate()
    expect(() => assertShape(result(scenario, sortOnWalk(10_000)))).toThrow(
      'sorted 10000 rows in an explicit Sort; expected at most 50',
    )
    expect(() => assertShape(result(scenario, sortInSubplan(51)))).toThrow('expected at most 50')
  })

  it('honors an explicit bound with a stated reason', async () => {
    const assertShape = await gate({ maxSortedRows: 200, maxSortedRowsReason: 'bounded lookup' })
    expect(() => assertShape(result(scenario, sortOnWalk(200)))).not.toThrow()
    expect(() => assertShape(result(scenario, sortOnWalk(201)))).toThrow('expected at most 200')
  })

  it('rejects an override without a reason', async () => {
    const { registerScenarioContract } = await loadGates()
    expect(() =>
      registerScenarioContract(scenario, {
        expectations: [
          { kind: 'usesIndexes', indexes: ['posts_pkey'], noSort: true, maxSortedRows: 200 },
        ],
      }),
    ).toThrow('maxSortedRowsReason')
  })

  it('still requires the index', async () => {
    const assertShape = await gate()
    expect(() => assertShape(result(scenario, { ...scan, 'Index Name': 'other_idx' }))).toThrow(
      'must use index(es) posts_pkey',
    )
  })

  it('keeps the walk-only Sort input cap independent of subplans', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'usesIndexes', indexes: ['posts_pkey'], noSort: true },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 0, ignoreSubplanSorts: true },
      ],
    })
    expect(() => assertRequiredPlanShape(result(scenario, sortInSubplan(15)))).not.toThrow()
    expect(() => assertRequiredPlanShape(result(scenario, sortOnWalk(15)))).toThrow(
      'processed 15 Sort input rows',
    )
  })
})
