import { describe, expect, it, vi } from 'vitest'
import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'

function makeResult(scenarioId: string, captureIndex: number, calls: number): ExplainResult {
  const plan: PlanNode = { 'Node Type': 'Result', 'Actual Rows': 1 }
  return {
    name: `query_${captureIndex}`,
    scenario_id: scenarioId,
    capture_index: captureIndex,
    query_text: '/* fnCallCapProbe */',
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
    plan,
    function_calls:
      calls > 0 ? [{ funcname: 'fn_image_policy', calls, total_time: 1, self_time: 1 }] : [],
  }
}

describe('maxFunctionCalls captureIndex scoping', () => {
  it('enforces the call cap and presence check only on the matching captureIndex', async () => {
    vi.resetModules()
    const { registerScenarioContract } = await import('./plan-expectations.mts')
    const { assertRequiredPlanShape, assertScenarioFunctionCalls } =
      await import('./plan-gates.mts')
    registerScenarioContract('post-search-new', {
      expectations: [
        { kind: 'maxFunctionCalls', function: 'fn_image_policy', captureIndex: 1, max: 2 },
      ],
    })
    const other = makeResult('post-search-new', 2, 10)
    expect(() => assertRequiredPlanShape(other)).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [other])).toThrow(
      'never called capped function fn_image_policy',
    )
    const ok = makeResult('post-search-new', 1, 2)
    expect(() => assertRequiredPlanShape(ok)).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [other, ok])).not.toThrow()
    const over = makeResult('post-search-new', 1, 3)
    expect(() => assertRequiredPlanShape(over)).toThrow('called fn_image_policy 3 times')
  })

  it('requires call counts and rejects any call on a capture with a zero cap', async () => {
    vi.resetModules()
    const { registerScenarioContract } = await import('./plan-expectations.mts')
    const { assertRequiredPlanShape, assertScenarioFunctionCalls } =
      await import('./plan-gates.mts')
    registerScenarioContract('post-search-new', {
      expectations: [
        { kind: 'maxFunctionCalls', function: 'fn_image_policy', captureIndex: 0, max: 0 },
      ],
    })

    const page = makeResult('post-search-new', 0, 0)
    const other = makeResult('post-search-new', 1, 1)
    expect(() => assertRequiredPlanShape(page)).not.toThrow()
    expect(() => assertRequiredPlanShape(other)).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [page, other])).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [other])).toThrow(
      'did not capture call counts for fn_image_policy',
    )
    expect(() => assertRequiredPlanShape(makeResult('post-search-new', 0, 1))).toThrow(
      'called fn_image_policy 1 times',
    )
  })
})
