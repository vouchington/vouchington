import type { ExplainResult } from '@vouchington/explain-plan'
import { afterEach, describe, expect, it, vi } from 'vitest'

function result(
  scenarioId: string,
  node: Record<string, unknown>,
  query = 'SELECT id FROM posts',
): ExplainResult {
  return {
    name: 'capturedQuery',
    scenario_id: scenarioId,
    query_text: query,
    plan: { Plan: { 'Node Type': 'Result', 'Actual Rows': 1, 'Actual Loops': 1, Plans: [node] } },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

async function loadGates() {
  vi.resetModules()
  const gates = await import('./plan-gates.mts')
  const expectations = await import('./plan-expectations.mts')
  return { ...gates, ...expectations }
}

describe('plan expectation registry', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('rejects unknown scenario ids and expectation kinds', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    expect(() => registerScenarioContract('invented', { expectations: [] })).toThrow(
      'Unknown EXPLAIN scenario',
    )
    expect(() =>
      registerScenarioContract('post-search-new', {
        expectations: [{ kind: 'invented' } as never],
      }),
    ).toThrow('Unknown plan expectation kind')
    expect(() => assertRequiredPlanShape(result('invented', { 'Node Type': 'Result' }))).toThrow(
      'Unknown EXPLAIN scenario',
    )
  })

  it('rejects a registered scenario without any captured result', async () => {
    const { registerScenarioContract, assertPlanRegistry } = await loadGates()
    registerScenarioContract('post-search-new', { expectations: [] })
    expect(() => assertPlanRegistry(['post-search-hot'])).toThrow('has no captured result')
    expect(() => assertPlanRegistry(['post-search-new'])).not.toThrow()
  })

  it('checks only registrations inside the scope a shard runs', async () => {
    const { registerScenarioContract, assertPlanRegistry } = await loadGates()
    registerScenarioContract('post-search-new', { expectations: [] })
    expect(() => assertPlanRegistry([], ['post-search-hot'])).not.toThrow()
    expect(() => assertPlanRegistry([], ['post-search-new'])).toThrow('has no captured result')
  })

  it('evaluates query binding, index and processed-row limits from one registry entry', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    registerScenarioContract('post-metrics-batch', {
      expectations: [
        { kind: 'queryBinds', token: 'requested_posts' },
        { kind: 'usesIndexes', indexes: ['posts_pkey'] },
        { kind: 'maxProcessedRows', relation: 'posts', max: 3 },
        { kind: 'forbidCorrelatedAggregates' },
      ],
    })
    const scan = {
      'Node Type': 'Index Scan',
      'Relation Name': 'posts__default',
      'Index Name': 'posts_pkey',
      'Actual Rows': 1,
      'Rows Removed by Filter': 1,
      'Actual Loops': 1,
    }
    const good = result(
      'post-metrics-batch',
      scan,
      'WITH requested_posts AS (SELECT id FROM posts) SELECT id FROM requested_posts',
    )
    expect(() => assertRequiredPlanShape(good)).not.toThrow()
    expect(() =>
      assertRequiredPlanShape(
        result('post-metrics-batch', { ...scan, 'Rows Removed by Filter': 3 }, good.query_text),
      ),
    ).toThrow('processed 4 rows')
    expect(() =>
      assertRequiredPlanShape(result('post-metrics-batch', scan, 'SELECT id FROM posts')),
    ).toThrow('requested_posts')
    expect(() =>
      assertRequiredPlanShape(
        result('post-metrics-batch', { ...scan, 'Index Name': 'other' }, good.query_text),
      ),
    ).toThrow('posts_pkey')
  })

  it('caps combined rows across equivalent indexes and repeated probes', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    registerScenarioContract('post-metrics-batch', {
      expectations: [
        { kind: 'usesIndexes', indexes: ['posts_a_idx', 'posts_b_idx'], anyOf: true, maxRows: 4 },
      ],
    })
    const assertPlan = (node: Record<string, unknown>) =>
      assertRequiredPlanShape(result('post-metrics-batch', node))
    const scan = (index: string, loops = 2) => ({
      'Node Type': 'Index Scan',
      'Relation Name': 'posts__default',
      'Index Name': index,
      'Actual Rows': 1,
      'Rows Removed by Filter': 1,
      'Actual Loops': loops,
    })
    expect(() => assertPlan(scan('posts_b_idx'))).not.toThrow()
    expect(() => assertPlan(scan('other'))).toThrow('one of index(es) posts_a_idx, posts_b_idx')
    expect(() => assertPlan(scan('posts_b_idx', 3))).toThrow('processed 6 rows')
    const combined = { 'Node Type': 'Append', Plans: [scan('posts_a_idx'), scan('posts_b_idx')] }
    expect(() => assertPlan(combined)).toThrow(
      'processed 8 rows on posts_a_idx, posts_b_idx; expected at most 4',
    )
  })

  it('fails an executing unpruned parent and passes when only one leaf executes', async () => {
    const { assertRequiredPlanShape } = await loadGates()
    const scans = [
      {
        'Node Type': 'Index Scan',
        'Relation Name': 'posts__default',
        'Actual Rows': 1,
        'Actual Loops': 1,
      },
      {
        'Node Type': 'Index Scan',
        'Relation Name': 'posts__p_later',
        'Actual Rows': 1,
        'Actual Loops': 1,
      },
    ]
    const unpruned = result('post-search-new', { 'Node Type': 'Append', Plans: scans })
    expect(() => assertRequiredPlanShape(unpruned)).toThrow('without crossPartition reason')
    expect(() => assertRequiredPlanShape(unpruned)).toThrow(
      /Plan it got:\nResult rows=1\n {2}Append\n {4}Index Scan posts__default rows=1/,
    )
    scans[1]!['Actual Loops'] = 0
    expect(() => assertRequiredPlanShape(unpruned)).not.toThrow()
  })

  it('accepts an explicit cross-partition reason for intentional fanout', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    registerScenarioContract('post-search-new', {
      expectations: [],
      crossPartition: { posts: 'This fixture deliberately reads adjacent date windows.' },
    })
    const unpruned = result('post-search-new', {
      'Node Type': 'Append',
      Plans: [
        {
          'Node Type': 'Index Scan',
          'Relation Name': 'posts__default',
          'Actual Rows': 1,
          'Actual Loops': 1,
        },
        {
          'Node Type': 'Index Scan',
          'Relation Name': 'posts__p_later',
          'Actual Rows': 1,
          'Actual Loops': 1,
        },
      ],
    })
    expect(() => assertRequiredPlanShape(unpruned)).not.toThrow()
  })

  it('matches nested partition parents by their longest name', async () => {
    const { assertRequiredPlanShape } = await loadGates()
    const scan = result('post-search-new', {
      'Node Type': 'Append',
      Plans: [
        {
          'Node Type': 'Index Scan',
          'Relation Name': 'relation__post__category__topic__votes__default',
          'Actual Rows': 1,
          'Actual Loops': 1,
        },
        {
          'Node Type': 'Index Scan',
          'Relation Name': 'relation__post__category__topic__votes__p_later',
          'Actual Rows': 1,
          'Actual Loops': 1,
        },
      ],
    })
    expect(() => assertRequiredPlanShape(scan)).toThrow('relation__post__category__topic__votes')
  })

  it('caps actual function calls and rejects a cap no captured query exercises', async () => {
    const { registerScenarioContract, assertRequiredPlanShape, assertScenarioFunctionCalls } =
      await loadGates()
    registerScenarioContract('post-search-new', {
      expectations: [{ kind: 'maxFunctionCalls', function: 'fn_image_policy', max: 2 }],
    })
    const captured = result('post-search-new', { 'Node Type': 'Result' })
    captured.function_calls = [
      { funcname: 'fn_image_policy', calls: 2, total_time: 1, self_time: 1 },
    ]
    expect(() => assertRequiredPlanShape(captured)).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [captured])).not.toThrow()
    captured.function_calls[0]!.calls = 3
    expect(() => assertRequiredPlanShape(captured)).toThrow('called fn_image_policy 3 times')
    captured.function_calls = []
    expect(() => assertScenarioFunctionCalls('post-search-new', [captured])).toThrow(
      'never called capped function fn_image_policy',
    )
  })

  it('applies a function-call cap and its presence check only to the selected capture', async () => {
    const { registerScenarioContract, assertRequiredPlanShape, assertScenarioFunctionCalls } =
      await loadGates()
    registerScenarioContract('post-search-new', {
      expectations: [
        { kind: 'maxFunctionCalls', function: 'fn_image_policy', captureIndex: 1, max: 2 },
      ],
    })
    const captured = result('post-search-new', { 'Node Type': 'Result' })
    captured.capture_index = 1
    captured.function_calls = [
      { funcname: 'fn_image_policy', calls: 3, total_time: 1, self_time: 1 },
    ]
    const other = { ...captured, capture_index: 2 }
    expect(() => assertRequiredPlanShape(other)).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [other])).toThrow(
      'never called capped function',
    )
    expect(() => assertRequiredPlanShape(captured)).toThrow('called fn_image_policy 3 times')
    captured.function_calls[0]!.calls = 2
    expect(() => assertRequiredPlanShape(captured)).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [other, captured])).not.toThrow()
  })

  it('requires recorded counts and rejects any call on a capture with a zero cap', async () => {
    const { registerScenarioContract, assertRequiredPlanShape, assertScenarioFunctionCalls } =
      await loadGates()
    registerScenarioContract('post-search-new', {
      expectations: [
        { kind: 'maxFunctionCalls', function: 'fn_image_policy', captureIndex: 0, max: 0 },
      ],
    })
    const page = result('post-search-new', { 'Node Type': 'Result' })
    page.capture_index = 0
    const other = {
      ...page,
      capture_index: 1,
      function_calls: [{ funcname: 'fn_image_policy', calls: 1, total_time: 1, self_time: 1 }],
    }
    expect(() => assertRequiredPlanShape(other)).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [page, other])).toThrow(
      'did not capture call counts',
    )
    page.function_calls = []
    expect(() => assertRequiredPlanShape(page)).not.toThrow()
    expect(() => assertScenarioFunctionCalls('post-search-new', [page, other])).not.toThrow()
    page.function_calls = other.function_calls
    expect(() => assertRequiredPlanShape(page)).toThrow('called fn_image_policy 1 times')
  })

  it('rejects a function-call cap when launched parallel workers make leader counts incomplete', async () => {
    const { registerScenarioContract, assertRequiredPlanShape } = await loadGates()
    registerScenarioContract('post-search-new', {
      expectations: [{ kind: 'maxFunctionCalls', function: 'fn_image_policy', max: 2 }],
    })
    const captured = result('post-search-new', {
      'Node Type': 'Gather',
      'Workers Launched': 2,
      Plans: [{ 'Node Type': 'Seq Scan', 'Relation Name': 'posts' }],
    })
    captured.function_calls = [
      { funcname: 'fn_image_policy', calls: 1, total_time: 1, self_time: 1 },
    ]
    expect(() => assertRequiredPlanShape(captured)).toThrow('parallel workers')

    captured.function_calls_serial = true
    expect(() => assertRequiredPlanShape(captured)).not.toThrow()
    captured.function_calls_serial = false

    captured.plan = result('post-search-new', {
      'Node Type': 'Gather',
      'Workers Launched': 0,
      Plans: [{ 'Node Type': 'Seq Scan', 'Relation Name': 'posts' }],
    }).plan
    expect(() => assertRequiredPlanShape(captured)).not.toThrow()
  })
})
