import { describe, expect, it } from 'vitest'
import type { ExplainResult } from '@vouchington/explain-plan'
import { registerScenarioContract } from './plan-expectations.mts'
import { assertRequiredPlanShape } from './plan-gates.mts'
import { assertRequiredQueryNames } from './plan-uuid-page-delete.mts'
import { gatedRelationReads } from './statistics-sample-guard.mts'

const relation = 'copyright_notice_email_intake_recommendation_identities'
const primaryIndex = 'copyright_notice_email_intake_recommendation_identities_pkey'

function makeCapture(
  scenario: string,
  queryText: string,
  plan: Record<string, unknown>,
  extra: Partial<ExplainResult> = {},
): ExplainResult {
  return {
    name: `${scenario}:force_custom_plan`,
    scenario_id: scenario,
    query_text: queryText,
    plan: { Plan: plan },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
    plan_cache_mode: 'force_custom_plan',
    ...extra,
  }
}

describe('ctePagedWrite boundedIndexRead', () => {
  it('verifies materialized lateral CTE page and target probe, rejecting Sort or Bitmap scans', () => {
    const scenario = 'copyright-unlinked-email-recommendation-retention-at-cap'
    const candidateIndex = 'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__intake_output'
    const unreviewedIndex = 'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__unreviewed'
    registerScenarioContract(scenario, {
      allowEmptyResult: true,
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 1002 },
        {
          kind: 'boundedIndexRead',
          relation,
          index: candidateIndex,
          keys: ['copyright_notice_email_intake_id'],
          ctePagedWrite: {
            cte: 'page',
            operation: 'Update',
            targetIndex: primaryIndex,
            targetIndexes: [primaryIndex, unreviewedIndex],
            targetKey: 'id',
            candidateBound: 'eq',
          },
        },
      ],
    })

    const buildPlan = (
      candidateNode: Record<string, unknown>,
      targetCond: string,
      targetFilter?: string,
    ) => ({
      'Node Type': 'ModifyTable',
      Operation: 'Update',
      'Relation Name': relation,
      'Actual Rows': 0,
      'Actual Loops': 1,
      Plans: [
        { 'Node Type': 'Result', 'Parent Relationship': 'InitPlan', 'Subplan Name': 'CTE receipt' },
        {
          'Node Type': 'Nested Loop',
          'Parent Relationship': 'InitPlan',
          'Subplan Name': 'CTE page',
          Plans: [
            { 'Node Type': 'CTE Scan', 'CTE Name': 'receipt', 'Parent Relationship': 'Outer' },
            { 'Node Type': 'Limit', 'Parent Relationship': 'Inner', Plans: [candidateNode] },
          ],
        },
        {
          'Node Type': 'CTE Scan',
          'CTE Name': 'page',
          'Parent Relationship': 'InitPlan',
          'Subplan Name': 'InitPlan 4',
        },
        {
          'Node Type': 'Index Scan',
          'Relation Name': relation,
          'Index Name': unreviewedIndex,
          'Index Cond': targetCond,
          ...(targetFilter !== undefined ? { Filter: targetFilter } : {}),
          'Actual Rows': 500,
          'Actual Loops': 1,
        },
      ],
    })

    const candidateScan = {
      'Node Type': 'Index Only Scan',
      'Parent Relationship': 'Outer',
      'Relation Name': relation,
      'Index Name': candidateIndex,
      'Index Cond': '(copyright_notice_email_intake_id = receipt.id)',
      'Actual Rows': 500,
      'Actual Loops': 1,
    }
    const valid = makeCapture(
      scenario,
      '/* deleteUnlinkedCopyrightEmailRecommendations */',
      buildPlan(candidateScan, '(id = ANY ((InitPlan 4).col1))'),
    )
    expect(() => assertRequiredPlanShape(valid)).not.toThrow()
    expect(gatedRelationReads(valid)).toEqual([])

    const targetWithRecheckFilter = makeCapture(
      scenario,
      '/* deleteUnlinkedCopyrightEmailRecommendations */',
      buildPlan(
        candidateScan,
        '(id = ANY ((InitPlan 4).col1))',
        '(copyright_notice_email_intake_id = receipt.id)',
      ),
    )
    expect(() => assertRequiredPlanShape(targetWithRecheckFilter)).not.toThrow()

    const badCandidateFilter = makeCapture(
      scenario,
      '/* deleteUnlinkedCopyrightEmailRecommendations */',
      buildPlan(
        {
          'Node Type': 'Index Scan',
          'Parent Relationship': 'Outer',
          'Relation Name': relation,
          'Index Name': candidateIndex,
          'Index Cond': '(copyright_notice_email_intake_id = receipt.id)',
          Filter: '(NOT is_retained_for_review)',
          'Actual Rows': 500,
          'Actual Loops': 1,
        },
        '(id = ANY ((InitPlan 4).col1))',
      ),
    )
    expect(() => assertRequiredPlanShape(badCandidateFilter)).toThrow('must bound CTE page')

    const badTargetScan = makeCapture(
      scenario,
      '/* deleteUnlinkedCopyrightEmailRecommendations */',
      buildPlan(
        {
          'Node Type': 'Index Only Scan',
          'Parent Relationship': 'Outer',
          'Relation Name': relation,
          'Index Name': candidateIndex,
          'Index Cond': '(copyright_notice_email_intake_id = receipt.id)',
          'Actual Rows': 500,
          'Actual Loops': 1,
        },
        '(id = $1)',
      ),
    )
    expect(() => assertRequiredPlanShape(badTargetScan)).toThrow('must probe')
  })

  it('requires optionalSiblingRelation to appear in at least one capture per plan mode', () => {
    const scenario = 'copyright-ai-run-retention-at-cap'
    const index = 'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__payloadless_id'
    registerScenarioContract(scenario, {
      allowEmptyResult: true,
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 1500 },
        {
          kind: 'boundedIndexRead',
          relation,
          index,
          keys: ['id'],
          ctePagedWrite: {
            cte: 'candidates',
            operation: 'Delete',
            targetIndex: primaryIndex,
            targetIndexes: [primaryIndex, index],
            targetKey: 'id',
            candidateBound: 'lt',
            optionalSiblingRelation: true,
          },
        },
      ],
    })

    const siblingPlan = makeCapture(scenario, '/* deleteOldCopyrightAiRunBatch */', {
      'Node Type': 'ModifyTable',
      Operation: 'Delete',
      'Relation Name': 'copyright_notice_appeal_recommendations',
      'Actual Rows': 500,
      'Actual Loops': 1,
      Plans: [],
    })
    expect(() => assertRequiredPlanShape(siblingPlan)).not.toThrow()
    expect(() => assertRequiredQueryNames(scenario, [siblingPlan], ['force_custom_plan'])).toThrow(
      `did not capture ${relation} in force_custom_plan`,
    )

    const emailPlan = makeCapture(scenario, '/* deleteOldCopyrightAiRunBatch */', {
      'Node Type': 'ModifyTable',
      Operation: 'Delete',
      'Relation Name': relation,
      'Actual Rows': 500,
      'Actual Loops': 1,
      Plans: [
        {
          'Node Type': 'Limit',
          'Parent Relationship': 'InitPlan',
          'Subplan Name': 'CTE candidates',
          Plans: [
            {
              'Node Type': 'Index Only Scan',
              'Parent Relationship': 'Outer',
              'Relation Name': relation,
              'Index Name': index,
              'Index Cond': '(id < $1)',
              'Actual Rows': 500,
              'Actual Loops': 1,
            },
          ],
        },
        {
          'Node Type': 'CTE Scan',
          'CTE Name': 'candidates',
          'Parent Relationship': 'InitPlan',
          'Subplan Name': 'InitPlan 1',
        },
        {
          'Node Type': 'Index Scan',
          'Relation Name': relation,
          'Index Name': index,
          'Index Cond': '((id = ANY ((InitPlan 1).col1)) AND (id < $1))',
          'Actual Rows': 500,
          'Actual Loops': 1,
        },
      ],
    })
    expect(() => assertRequiredPlanShape(emailPlan)).not.toThrow()
    expect(gatedRelationReads(emailPlan)).toEqual([])
    expect(() =>
      assertRequiredQueryNames(scenario, [siblingPlan, emailPlan], ['force_custom_plan']),
    ).not.toThrow()

    const inlinedPlan = makeCapture(scenario, '/* deleteOldCopyrightAiRunBatch */', {
      'Node Type': 'ModifyTable',
      Operation: 'Delete',
      'Relation Name': relation,
      'Actual Rows': 500,
      'Actual Loops': 1,
      Plans: [
        {
          'Node Type': 'Limit',
          'Parent Relationship': 'InitPlan',
          'Subplan Name': 'InitPlan 1',
          Plans: [
            {
              'Node Type': 'Index Only Scan',
              'Parent Relationship': 'Outer',
              'Relation Name': relation,
              'Index Name': index,
              'Index Cond': '(id < $1)',
              'Actual Rows': 500,
              'Actual Loops': 1,
            },
          ],
        },
        {
          'Node Type': 'Index Scan',
          'Relation Name': relation,
          'Index Name': index,
          'Index Cond': '((id = ANY ((InitPlan 1).col1)) AND (id < $1))',
          Filter: '(input_sha256 IS NULL)',
          'Actual Rows': 500,
          'Actual Loops': 1,
        },
      ],
    })
    expect(() => assertRequiredPlanShape(inlinedPlan)).not.toThrow()
    expect(gatedRelationReads(inlinedPlan)).toEqual([])
  })
})
