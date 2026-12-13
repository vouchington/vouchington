import { alternativeProbe } from './seq-scan-ties.mts'
import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'
import { describe, expect, it } from 'vitest'
import { assertNoExcessivePlanWork } from './excessive-plan-work.mts'

describe('paired plan work allowances', () => {
  it.each(['force_custom_plan', 'force_generic_plan'] as const)(
    'only excuses sustained selective scans for comparable alternatives in %s',
    mode => {
      const capture = (cost: number) => ({
        ...measuredPlan({
          ...wholeScan(1),
          'Rows Removed by Filter': 10_400,
          'Total Cost': 100,
        }),
        name: `boundedPage:${mode}`,
        plan_cache_mode: mode,
        probes: {
          no_seq_scan: alternativeProbe(
            { settings: { enable_seqscan: 'off' }, total_cost: cost },
            true,
          ),
        },
      })
      const replay = (first: number, second: number) =>
        assertNoExcessivePlanWork([capture(first)], [capture(second)])

      expect(() => replay(105, 105)).not.toThrow()
      expect(() => replay(50, 50)).not.toThrow()
      expect(() => replay(300, 300)).not.toThrow()
      expect(() => replay(301, 301)).toThrow('scanned:posts')
      expect(() => replay(10_000, 105)).not.toThrow()
      expect(() => replay(49, 49)).toThrow('scanned:posts')
      expect(() => replay(10_000, 10_000)).toThrow('scanned:posts')
    },
  )

  it('does not excuse a newly selective scan from the legacy scan baseline', () => {
    const result = {
      ...measuredPlan({
        ...wholeScan(1),
        'Relation Name': 'users',
        'Rows Removed by Filter': 25_106,
      }),
      scenario_id: 'engagement-follow-topics',
      name: 'getFollowTopicsRecipients:force_custom_plan',
    }
    expect(() => assertNoExcessivePlanWork([result], [result])).toThrow('scanned:users')
  })

  it('allows scan variation and a single spike but rejects sustained growth', () => {
    const refresh = (rows: number) => ({
      ...measuredPlan({
        ...wholeScan(1),
        'Relation Name': 'url_hostnames',
        'Rows Removed by Filter': rows - 1,
      }),
      scenario_id: 'mv-platform-stats-refresh',
      name: 'mv-platform-stats-refresh:force_custom_plan',
    })
    expect(() => assertNoExcessivePlanWork([refresh(24_756)], [refresh(31_000)])).not.toThrow()
    expect(() => assertNoExcessivePlanWork([refresh(90_000)], [refresh(50_000)])).not.toThrow()
    expect(() => assertNoExcessivePlanWork([refresh(80_000)], [refresh(90_000)])).toThrow(
      'scanned:url_hostnames (80000 and 90000 rows per execution)',
    )
  })

  it('keeps the topic sort allowance scoped to the measured plan mode', () => {
    const generic: ExplainResult = {
      ...measuredPlan({
        'Node Type': 'Sort',
        'Actual Rows': 25,
        'Actual Loops': 1,
        Plans: [{ ...wholeScan(42_288), 'Relation Name': 'topic_metrics' }],
      }),
      scenario_id: 'topic-search-best',
      name: 'buildTopicSearchQuery:force_generic_plan',
      plan_cache_mode: 'force_generic_plan',
    }
    expect(() => assertNoExcessivePlanWork([generic], [generic])).toThrow('sorted:topic_metrics')
  })

  it.each(['Sort', 'Hash'])('bounds the measured topic %s input in each capture', type => {
    const search = (rows: number) => ({
      ...measuredPlan({
        'Node Type': type,
        'Actual Rows': 25,
        'Actual Loops': 1,
        Plans: [{ ...wholeScan(rows), 'Relation Name': 'topic_metrics' }],
      }),
      scenario_id: 'topic-search-best',
      name: 'buildTopicSearchQuery:force_custom_plan',
    })
    expect(() => assertNoExcessivePlanWork([search(42_288)], [search(49_000)])).not.toThrow()
    expect(() => assertNoExcessivePlanWork([search(85_000)], [search(120_000)])).not.toThrow()
    expect(() => assertNoExcessivePlanWork([search(100_000)], [search(120_000)])).toThrow(
      'topic_metrics (100000 and 120000 rows per execution)',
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
