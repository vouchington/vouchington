import type { ExplainResult } from '@vouchington/explain-plan'
import { describe, expect, it } from 'vitest'
import { assertBufferBudget } from './buffer-gate.mts'

function bufferCapture(rows: number, hits: number, reads: number): ExplainResult {
  return {
    name: 'findPage:force_generic_plan',
    scenario_id: 'find-page',
    capture_index: 0,
    plan_cache_mode: 'force_generic_plan',
    // ast-grep-ignore: no-sql-in-backend-tests -- synthetic EXPLAIN capture
    query_text: 'SELECT 1',
    plan: {
      Plan: {
        'Node Type': 'Limit',
        'Actual Rows': rows,
        'Shared Hit Blocks': hits,
        'Shared Read Blocks': reads,
        Plans: [{ 'Node Type': 'Index Scan', 'Shared Hit Blocks': hits }],
      },
      Planning: { 'Shared Hit Blocks': 500 },
    },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-11-06T00:00:00.000Z',
  }
}

describe('EXPLAIN shared buffer budget', () => {
  it('counts the inclusive execution-root hits and reads once per returned row', () => {
    const atLimit = bufferCapture(2, 200, 56)
    const overLimit = bufferCapture(2, 200, 57)
    expect(() => assertBufferBudget([atLimit], [atLimit], {})).not.toThrow()
    expect(() => assertBufferBudget([overLimit], [overLimit], {})).toThrow('128.50')
  })

  it('gives empty results a budget and requires both captures to confirm excess work', () => {
    const cheapMiss = bufferCapture(0, 100, 0)
    const costlyMiss = bufferCapture(0, 0, 200)
    expect(() => assertBufferBudget([costlyMiss], [cheapMiss], {})).not.toThrow()
    expect(() => assertBufferBudget([costlyMiss], [costlyMiss], {})).toThrow('200.00')
  })

  it('ratchets confirmed overages for the exact capture and plan mode', () => {
    const baseline = {
      'find-page|0|findPage:force_generic_plan|force_generic_plan': {
        measured: 200,
        reason: 'Existing scan',
      },
    }
    const recorded = bufferCapture(1, 200, 0)
    const regressed = bufferCapture(1, 221, 0)
    const anotherCapture = { ...recorded, capture_index: 1 }
    expect(() => assertBufferBudget([recorded], [recorded], baseline)).not.toThrow()
    expect(() => assertBufferBudget([regressed], [regressed], baseline)).toThrow('limit 220')
    expect(() => assertBufferBudget([anotherCapture], [anotherCapture], baseline)).toThrow(
      'limit 128',
    )
  })

  it('rejects a missing repeat for a capture', () => {
    expect(() => assertBufferBudget([bufferCapture(1, 1, 0)], [], {})).toThrow(
      'Missing repeated buffer',
    )
  })
})
