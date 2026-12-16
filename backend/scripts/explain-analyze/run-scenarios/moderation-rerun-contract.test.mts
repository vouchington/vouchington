import { describe, expect, it } from 'vitest'
import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'
import { getScenarioContract } from '../plan-expectations.mts'
import { assertBoundedIndexRead } from '../plan-max-processed-rows.mts'
import { registerModerationRerunScenario } from './moderation-rerun-contract.mts'

const runs = 'moderation_report_judgement_runs'

function scan(index: string, condition: string, type = 'Index Scan') {
  return {
    'Node Type': type,
    'Relation Name': runs,
    'Parent Relationship': 'Outer',
    'Index Name': index,
    'Index Cond': condition,
    'Actual Rows': 1,
    'Actual Loops': 1,
  }
}

function capture(scenario: string, node: Record<string, unknown>, name = scenario): ExplainResult {
  return {
    name,
    scenario_id: scenario,
    query_text: scenario,
    plan: { Plan: node },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

function check(scenario: string, node: Record<string, unknown>, queryText = scenario): void {
  const result = { ...capture(scenario, node), query_text: queryText }
  const reads = getScenarioContract(scenario).expectations.filter(
    expectation => expectation.kind === 'boundedIndexRead',
  )
  expect(reads).toHaveLength(1)
  const nodes = collectPlanNodes(result.plan)
  for (const read of reads) assertBoundedIndexRead(result, nodes, read)
}

const composite = scan(
  `${runs}_moderation_report_id_id_key`,
  '((moderation_report_id = $1) AND (id = $2))',
)
const pkey = scan(`${runs}_pkey`, '(id = $1)')
const unconstrained = scan(`${runs}_moderation_report_id_id_key`, '(moderation_report_id = $1)')

describe('report rerun id lookups', () => {
  it.each(['report-rerun-status', 'report-rerun-result'] as const)(
    '%s accepts the pkey or the composite key and rejects unconstrained reads',
    scenario => {
      registerModerationRerunScenario(scenario)
      expect(() => check(scenario, pkey)).not.toThrow()
      expect(() => check(scenario, composite)).not.toThrow()
      expect(() => check(scenario, unconstrained)).toThrow('constrained by id')
      expect(() => check(scenario, { ...pkey, 'Node Type': 'Seq Scan' })).toThrow(
        'constrained by id',
      )
    },
  )

  it('report-rerun-success-complete accepts the composite key and rejects other reads', () => {
    const scenario = 'report-rerun-success-complete'
    registerModerationRerunScenario(scenario)
    const text = '/* insertReportJudgement:completeRun */ UPDATE moderation_report_judgement_runs'
    const update = (child: Record<string, unknown>) => ({
      'Node Type': 'ModifyTable',
      Operation: 'Update',
      'Relation Name': runs,
      'Actual Rows': 0,
      'Actual Loops': 1,
      Plans: [child],
    })
    expect(() => check(scenario, update(pkey), text)).not.toThrow()
    expect(() => check(scenario, update(composite), text)).not.toThrow()
    expect(() => check(scenario, update(unconstrained), text)).toThrow('constrained by id')
    expect(() => check(scenario, update({ ...pkey, 'Node Type': 'Seq Scan' }), text)).toThrow(
      'constrained by id',
    )
  })
})
