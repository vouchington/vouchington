import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'
import { describe, expect, it, vi } from 'vitest'
import { analyzePairedResults } from './analyze-command.mts'
import { getSelectiveScanRelations } from './excessive-plan-work.mts'
import { assertNoGenericPlanRegressions } from './generic-plan-regressions.mts'
import { alternativeProbe, costWithoutSeqScan } from './seq-scan-ties.mts'

describe('explain analyze paired results', () => {
  it('classifies and displays the same baseline and heavy names', () => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => {})
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const results = ['get_heavy_posts', 'get_posts:heavy', 'get_posts:heavy-follow-users'].map(
        name => ({
          name,
          // ast-grep-ignore: no-sql-in-backend-tests -- synthetic ExplainResult fixture for analyze-command unit test
          query_text: 'SELECT 1',
          plan: { Plan: { 'Node Type': 'Result' } },
          execution_time_ms: 1,
          planning_time_ms: 1,
          timestamp: new Date().toISOString(),
        }),
      )
      analyzePairedResults('fixture.json', results, results, {})
      const lines = output.mock.calls.flatMap(([text]) => String(text).split('\n'))
      expect(lines).toContain('| get_heavy_posts | baseline | 1.0 | 1.0 | - |')
      expect(lines).toContain('| get_posts | heavy | 1.0 | 1.0 | - |')
      expect(lines).toContain('| get_posts:heavy-follow-users | heavy | 1.0 | 1.0 | - |')
    } finally {
      output.mockRestore()
      diagnostic.mockRestore()
    }
  })

  it('rejects empty result sets', () => {
    expect(() => analyzePairedResults('fixture.json', [], [], {})).toThrow(
      'contains no query results',
    )
  })

  it('reports resource pressure without failing a bounded plan', () => {
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const spilling = measuredPlan({
        'Node Type': 'Sort',
        'Actual Rows': 25,
        'Actual Loops': 1,
        'Temp Written Blocks': 1,
      })
      expect(() => analyzePairedResults('fixture.json', [spilling], [spilling])).not.toThrow()
      expect(diagnostic.mock.calls.flat().join(' ')).toContain('temp-written')
    } finally {
      diagnostic.mockRestore()
    }
  })

  it('accepts a different bounded plan and buffer count on the repeated capture', () => {
    const first = measuredPlan({
      'Node Type': 'Index Scan',
      'Relation Name': 'posts',
      'Actual Rows': 25,
      'Actual Loops': 1,
      'Shared Hit Blocks': 250,
    })
    const repeat = measuredPlan({
      'Node Type': 'Hash',
      'Actual Rows': 25,
      'Actual Loops': 1,
      'Shared Hit Blocks': 4_500,
      Plans: [wholeScan(25)],
    })
    expect(() => analyzePairedResults('fixture.json', [first], [repeat])).not.toThrow()
  })

  it('rejects only sustained selective sequential scans of a large table', () => {
    const filtered = {
      ...wholeScan(25),
      'Rows Removed by Filter': 49_975,
      Filter: '(archived IS FALSE)',
    }
    const bad = measuredPlan(filtered)
    const indexed = measuredPlan({ ...filtered, 'Node Type': 'Index Scan' })
    expect(() => analyzePairedResults('fixture.json', [bad], [indexed])).not.toThrow()
    expect(() => analyzePairedResults('fixture.json', [bad], [bad])).toThrow('scanned:posts')
  })

  it('accepts a selective scan when the index alternative costs about the same', () => {
    // The legacy large-table registry does not include urls.
    const scan = {
      ...wholeScan(25),
      'Relation Name': 'urls',
      'Rows Removed by Filter': 49_975,
      'Total Cost': 900,
    }
    const result = measuredPlan(scan)
    const relations = getSelectiveScanRelations(result)
    expect(relations).toEqual(['urls'])
    expect(costWithoutSeqScan(result.plan, relations)).toBeUndefined()
    const alternative = costWithoutSeqScan(
      { Plan: { ...scan, 'Node Type': 'Index Scan', 'Total Cost': 880 } },
      relations,
    )
    if (alternative === undefined) throw new Error('Missing alternative plan cost')
    expect(alternative).toBe(880)
    const tied = {
      ...result,
      probes: {
        no_seq_scan: alternativeProbe(
          { settings: { enable_seqscan: 'off' }, total_cost: alternative },
          true,
        ),
      },
    }
    expect(() => analyzePairedResults('fixture.json', [tied], [tied])).not.toThrow()
  })

  it.each([
    ['Sort', 'sorted'],
    ['Hash', 'hashed'],
    ['Aggregate', 'hashed'],
  ])('rejects a %s over a large relation for a small result', (type, operation) => {
    const operator = {
      'Node Type': type,
      'Parent Relationship': 'Outer',
      'Actual Rows': 25,
      'Actual Loops': 1,
      Strategy: type === 'Aggregate' ? 'Hashed' : undefined,
      Plans: [
        {
          ...wholeScan(100_000),
          Filter: '(deleted_at IS NULL)',
          'Rows Removed by Filter': 9,
        },
      ],
    }
    const plan = measuredPlan({
      'Node Type': 'Limit',
      'Actual Rows': 25,
      'Actual Loops': 1,
      Plans: [operator],
    })
    expect(() => analyzePairedResults('fixture.json', [plan], [plan])).toThrow(`${operation}:posts`)
  })

  it('rejects sustained high buffer work even when the plan uses an index', () => {
    const plan = measuredPlan({
      'Node Type': 'Index Scan',
      'Relation Name': 'posts',
      'Actual Rows': 25,
      'Actual Loops': 1,
      'Shared Hit Blocks': 30_000,
    })
    expect(() => analyzePairedResults('fixture.json', [plan], [plan])).toThrow(
      'EXPLAIN buffer budget exceeded',
    )
  })
})

function wholeScan(rows: number) {
  return {
    'Node Type': 'Seq Scan',
    'Relation Name': 'posts',
    'Parent Relationship': 'Outer',
    'Actual Rows': rows,
    'Actual Loops': 1,
  }
}

function measuredPlan(root: PlanNode): ExplainResult {
  return {
    name: 'boundedPage:force_custom_plan',
    scenario_id: 'bounded-page',
    capture_index: 0,
    plan_cache_mode: 'force_custom_plan',
    query_text: '',
    plan: { Plan: root },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-11-06T00:00:00.000Z',
  }
}

describe('generic plan regression gate', () => {
  it('rejects a repeated generic slowdown for the same scenario statement', () => {
    const custom = planResult('force_custom_plan', 23.739)
    const generic = planResult('force_generic_plan', 5803.19)
    const sameSqlDifferentCapture = [
      { ...custom, capture_index: 1, execution_time_ms: 6000 },
      { ...generic, capture_index: 1, execution_time_ms: 6000 },
    ]
    expect(() =>
      assertNoGenericPlanRegressions(
        [custom, generic, ...sameSqlDifferentCapture],
        [
          ...sameSqlDifferentCapture,
          { ...generic, execution_time_ms: 5926.598 },
          { ...custom, execution_time_ms: 23.666 },
        ],
      ),
    ).toThrow(/story-post-related-url-active-relations-maximum.*capture 0.*244\.5x.*250\.4x/)
  })

  it.each([
    { case: 'a one-pass outlier', custom: 25, generic: 600, repeatCustom: 24, repeatGeneric: 25 },
    {
      case: 'a slow cold custom capture',
      custom: 1238,
      generic: 295,
      repeatCustom: 290,
      repeatGeneric: 291,
    },
    {
      case: 'a small absolute increase',
      custom: 0.027,
      generic: 2.454,
      repeatCustom: 0.027,
      repeatGeneric: 2.462,
    },
    {
      case: 'a large increase below the ratio threshold',
      custom: 90,
      generic: 300,
      repeatCustom: 95,
      repeatGeneric: 310,
    },
  ])('allows $case', ({ custom, generic, repeatCustom, repeatGeneric }) => {
    expect(() =>
      assertNoGenericPlanRegressions(
        [planResult('force_custom_plan', custom), planResult('force_generic_plan', generic)],
        [
          planResult('force_custom_plan', repeatCustom),
          planResult('force_generic_plan', repeatGeneric),
        ],
      ),
    ).not.toThrow()
  })

  it('applies the standard timing safeguard to each report-only continuation capture', () => {
    const scenario = 'community-moderation-queue-report-continuation'
    const custom = {
      ...planResult('force_custom_plan', 500),
      scenario_id: scenario,
      name: 'searchCommunityModerationQueue:force_custom_plan',
    }
    const generic = {
      ...planResult('force_generic_plan', 5_001),
      scenario_id: scenario,
      name: 'searchCommunityModerationQueue:force_generic_plan',
    }
    const results = [custom, generic]
    expect(() => assertNoGenericPlanRegressions(results, results)).toThrow(
      /community-moderation-queue-report-continuation capture 0/,
    )

    const anotherCapture = results.map(result => ({ ...result, capture_index: 1 }))
    expect(() => assertNoGenericPlanRegressions(anotherCapture, anotherCapture)).toThrow(
      /community-moderation-queue-report-continuation capture 1/,
    )
  })

  it('does not compare different scenarios or statements', () => {
    const custom = planResult('force_custom_plan', 10)
    const generic = planResult('force_generic_plan', 1000)
    const results = [
      custom,
      { ...generic, capture_index: 1 },
      { ...generic, scenario_id: 'another-scenario' },
      // ast-grep-ignore: no-sql-in-backend-tests -- synthetic ExplainResult fixture for analyze-command unit test
      { ...generic, query_text: 'SELECT 2' },
    ]
    expect(() => assertNoGenericPlanRegressions(results, results)).not.toThrow()
  })
})

function planResult(
  mode: 'force_custom_plan' | 'force_generic_plan',
  executionTimeMs: number,
): ExplainResult {
  return {
    name: `storyPostRelatedUrlProjectionActiveRelationIds:${mode}`,
    scenario_id: 'story-post-related-url-active-relations-maximum',
    capture_index: 0,
    plan_cache_mode: mode,
    // ast-grep-ignore: no-sql-in-backend-tests -- synthetic ExplainResult fixture for analyze-command unit test
    query_text: 'SELECT 1',
    plan: { Plan: { 'Node Type': 'Result' } },
    execution_time_ms: executionTimeMs,
    planning_time_ms: 1,
    timestamp: '2026-11-06T00:00:00.000Z',
  }
}
