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

describe('EXPLAIN input row budgets', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('caps the rows a sort reads even when its parent consumes one result', async () => {
    const { assertRequiredPlanShape, registerScenarioContract } = await loadGates()
    const scenario = 'rss-ingest-identities-at-cap'
    registerScenarioContract(scenario, {
      expectations: [{ kind: 'maxInputRows', nodeType: 'Sort', max: 500 }],
    })
    const sort = (rows: number) =>
      result(scenario, {
        'Node Type': 'Incremental Sort',
        'Actual Rows': 1,
        'Actual Loops': 1,
        Plans: [
          {
            'Node Type': 'Function Scan',
            'Parent Relationship': 'Outer',
            'Actual Rows': rows,
            'Actual Loops': 1,
          },
        ],
      })
    expect(() => assertRequiredPlanShape(sort(500))).not.toThrow()
    expect(() => assertRequiredPlanShape(sort(501))).toThrow(
      'processed 501 Sort input rows; expected at most 500',
    )
  })

  it('applies a sort budget only to its selected capture', async () => {
    const { assertRequiredPlanShape, registerScenarioContract } = await loadGates()
    const scenario = 'copyright-receipt-review-retirement-continuation'
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 0, max: 501 },
        { kind: 'maxInputRows', nodeType: 'Sort', captureIndex: 1, max: 0 },
      ],
    })
    const sort = (rows: number, capture_index: number) => ({
      ...result(scenario, {
        'Node Type': 'Sort',
        Plans: [
          {
            'Node Type': 'Result',
            'Parent Relationship': 'Outer',
            'Actual Rows': rows,
            'Actual Loops': 1,
          },
        ],
      }),
      capture_index,
    })
    expect(() => assertRequiredPlanShape(sort(501, 0))).not.toThrow()
    expect(() => assertRequiredPlanShape(sort(502, 0))).toThrow('expected at most 501')
    expect(() => assertRequiredPlanShape(sort(1, 1))).toThrow('expected at most 0')
  })

  it('sums function scan input rows across loops and nodes', async () => {
    const { assertRequiredPlanShape, registerScenarioContract } = await loadGates()
    const scenario = 'rss-ingest-source-associations-at-cap'
    registerScenarioContract(scenario, {
      expectations: [{ kind: 'maxInputRows', nodeType: 'Function Scan', max: 500 }],
    })
    const scan = (rows: number, loops: number) => ({
      'Node Type': 'Function Scan',
      'Actual Rows': rows,
      'Actual Loops': loops,
      'Rows Removed by Filter': 1,
    })
    const plan = (rows: number) =>
      result(scenario, {
        'Node Type': 'Append',
        Plans: [scan(249, 1), scan(rows, 2), scan(0, 0)],
      })
    expect(() => assertRequiredPlanShape(plan(124))).not.toThrow()
    expect(() => assertRequiredPlanShape(plan(125))).toThrow(
      'processed 502 Function Scan input rows; expected at most 500',
    )
  })
})

describe('EXPLAIN function call budgets', () => {
  it('requires counters and forbids calls when the function cap is zero', async () => {
    const { registerScenarioContract, assertRequiredPlanShape, assertScenarioFunctionCalls } =
      await loadGates()
    registerScenarioContract('post-search-new', {
      expectations: [{ kind: 'maxFunctionCalls', function: 'fn_fallback', max: 0 }],
    })
    const captured = result('post-search-new', { 'Node Type': 'Result' })
    expect(() => assertRequiredPlanShape(captured)).toThrow('must capture function calls')
    captured.function_calls = []
    expect(() => assertRequiredPlanShape(captured)).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [captured])).not.toThrow()
    captured.function_calls = [{ funcname: 'fn_fallback', calls: 1, total_time: 1, self_time: 1 }]
    expect(() => assertRequiredPlanShape(captured)).toThrow('called fn_fallback 1 times')
  })
})
