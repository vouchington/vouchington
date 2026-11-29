import type { ExplainResult } from '@vouchington/explain-plan'
import { describe, expect, it } from 'vitest'
import { registerScenarioContract } from './plan-expectations.mts'
import { assertRequiredPlanShape } from './plan-gates.mts'

describe('maxPartitionLeaves', () => {
  it('limits executed partition leaves on the selected capture', () => {
    const scenario = 'ai-usage-retention-full-fold-page'
    registerScenarioContract(scenario, {
      crossPartition: { ai_usage_records: 'A page can span two months.' },
      expectations: [
        { kind: 'maxPartitionLeaves', parent: 'ai_usage_records', max: 2, captureIndex: 1 },
      ],
    })
    const scans = [1, 2, 3].map(month => ({
      'Node Type': 'Index Scan',
      'Relation Name': `ai_usage_records__p_2083_0${month}`,
      'Actual Rows': 0,
      'Actual Loops': 1,
    }))
    const plan: ExplainResult = {
      name: 'ai-usage-retention-fold',
      scenario_id: scenario,
      query_text: '/* cleanupAiUsagePage.foldAndDelete */',
      plan: { Plan: { 'Node Type': 'Append', 'Actual Rows': 1, 'Actual Loops': 1, Plans: scans } },
      execution_time_ms: 1,
      planning_time_ms: 1,
      timestamp: '2026-01-01T00:00:00.000Z',
    }
    expect(() => assertRequiredPlanShape({ ...plan, capture_index: 0 })).not.toThrow()
    expect(() => assertRequiredPlanShape({ ...plan, capture_index: 1 })).toThrow('read 3 leaves')
    scans[2]!['Actual Loops'] = 0
    expect(() => assertRequiredPlanShape({ ...plan, capture_index: 1 })).not.toThrow()
  })
})
