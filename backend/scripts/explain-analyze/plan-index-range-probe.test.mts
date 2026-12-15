import { describe, expect, it } from 'vitest'
import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'
import { registerScenarioContract } from './plan-expectations.mts'
import { assertMaxProcessedRows } from './plan-max-processed-rows.mts'
import { gatedRelationReads } from './statistics-sample-guard.mts'

function capture(scenario: string, node: Record<string, unknown>): ExplainResult {
  return {
    name: scenario,
    scenario_id: scenario,
    query_text: scenario,
    plan: { Plan: { 'Node Type': 'Result', 'Actual Rows': 2, 'Actual Loops': 1, Plans: [node] } },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

describe('classifier slot refresh reads', () => {
  it('allows one candidate scan and checks the indexed prefix and total work', () => {
    const scenario = 'mv-trending-communities-refresh-classifier-slots'
    const table = 'community_classifier_slots'
    const slotIndex = 'community_classifier_slots_user_number_key'
    const cap = { kind: 'maxProcessedRows', relation: table, max: 9 } as const
    registerScenarioContract(scenario, {
      expectations: [
        cap,
        {
          kind: 'boundedIndexRead',
          relation: table,
          index: slotIndex,
          keys: ['user_id'],
          rangeProbe: { upperBoundKey: 'slot_number', allowSinglePassScan: true },
        },
      ],
    })
    const candidateScan = {
      'Node Type': 'Seq Scan',
      'Relation Name': table,
      'Actual Rows': 3,
      'Actual Loops': 1,
    }
    const indexRead = {
      'Index Name': slotIndex,
      'Index Cond': '((user_id = target.user_id) AND (slot_number <= target.slot_number))',
      'Actual Rows': 2,
      'Actual Loops': 3,
    }
    const indexProbe = { ...indexRead, 'Node Type': 'Index Scan', 'Relation Name': table }
    const bitmapProbe = {
      'Node Type': 'Bitmap Heap Scan',
      'Relation Name': table,
      'Lossy Heap Blocks': 0,
      'Actual Rows': 2,
      'Actual Loops': 3,
      Plans: [{ ...indexRead, 'Node Type': 'Bitmap Index Scan' }],
    }
    const plan = (prefix = bitmapProbe, candidates = candidateScan) =>
      capture(scenario, { 'Node Type': 'Result', Plans: [candidates, prefix] })
    expect(gatedRelationReads(plan())).toEqual([])
    expect(gatedRelationReads(capture(scenario, indexProbe))).toEqual([])
    expect(() => gatedRelationReads(plan({ ...bitmapProbe, 'Lossy Heap Blocks': 1 }))).toThrow(
      'indexed slot_number upper bound',
    )
    const unboundedPrefix = {
      ...bitmapProbe,
      Plans: [{ ...bitmapProbe.Plans[0]!, 'Index Cond': '(user_id = target.user_id)' }],
    }
    expect(() => gatedRelationReads(plan(unboundedPrefix))).toThrow(
      'indexed slot_number upper bound',
    )
    expect(() =>
      gatedRelationReads(plan(bitmapProbe, { ...candidateScan, 'Actual Loops': 2 })),
    ).toThrow('at most one candidate scan')
    const overCap = plan({ ...bitmapProbe, 'Actual Rows': 3 })
    expect(() => assertMaxProcessedRows(overCap, collectPlanNodes(overCap.plan), cap)).toThrow(
      'processed 12 rows',
    )
  })
})
