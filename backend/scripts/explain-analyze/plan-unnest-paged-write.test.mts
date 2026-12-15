import { describe, expect, it } from 'vitest'
import type { ExplainResult } from '@vouchington/explain-plan'
import { registerScenarioContract } from './plan-expectations.mts'
import { assertRequiredPlanShape } from './plan-gates.mts'
import { gatedRelationReads } from './statistics-sample-guard.mts'

const relation = 'copyright_notice_email_intake_recommendation_identities'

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

describe('unnestPagedWrite boundedIndexRead', () => {
  const scenario = 'copyright-receipt-review-retirement-first-page'
  const index = 'uq_cpyrght_ntc_eml_intk_rcmmndtn_idntts__retained_receipt'
  const eraseQuery = 'deleteRetiredCopyrightReviewedRecommendations'

  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'maxProcessedRows', relation, captureIndex: 3, max: 500 },
      {
        kind: 'boundedIndexRead',
        relation,
        index,
        keys: ['copyright_notice_email_intake_id'],
        lookupQueries: [eraseQuery],
        captureIndex: 3,
        unnestPagedWrite: { operation: 'Update' },
      },
    ],
  })

  it('verifies unnest Nested Loop and rejects Hash Join, missing Limit, or sibling reads', () => {
    const buildPlan = (joinType: string, includeLimit: boolean) => {
      const fnScan = {
        'Node Type': 'Function Scan',
        'Parent Relationship': 'Outer',
        'Function Name': 'unnest',
      }
      const limitOrScan = includeLimit
        ? {
            'Node Type': 'Subquery Scan',
            'Parent Relationship': 'Outer',
            Plans: [{ 'Node Type': 'Limit', 'Parent Relationship': 'Outer', Plans: [fnScan] }],
          }
        : fnScan
      const outer = {
        'Node Type': 'Aggregate',
        'Parent Relationship': 'Outer',
        Plans: [limitOrScan],
      }
      return {
        'Node Type': 'ModifyTable',
        Operation: 'Update',
        'Relation Name': relation,
        'Actual Rows': 250,
        'Actual Loops': 1,
        Plans: [
          {
            'Node Type': joinType,
            Plans: [
              outer,
              {
                'Node Type': 'Index Scan',
                'Parent Relationship': 'Inner',
                'Relation Name': relation,
                'Index Name': index,
                'Index Cond': '(copyright_notice_email_intake_id = "ANY_subquery".id)',
                Filter: '(is_retained_for_review AND (intake_case_id IS NULL))',
                'Actual Rows': 250,
                'Actual Loops': 1,
              },
            ],
          },
        ],
      }
    }

    const valid = makeCapture(scenario, `/* ${eraseQuery} */`, buildPlan('Nested Loop', true), {
      capture_index: 3,
    })
    expect(() => assertRequiredPlanShape(valid)).not.toThrow()
    expect(gatedRelationReads(valid)).toEqual([])

    const hashJoin = makeCapture(scenario, `/* ${eraseQuery} */`, buildPlan('Hash Join', true), {
      capture_index: 3,
    })
    expect(() => assertRequiredPlanShape(hashJoin)).toThrow('bounded unnest Nested Loop')

    const missingLimit = makeCapture(
      scenario,
      `/* ${eraseQuery} */`,
      buildPlan('Nested Loop', false),
      { capture_index: 3 },
    )
    expect(() => assertRequiredPlanShape(missingLimit)).toThrow('bounded unnest Nested Loop')

    const siblingClean = makeCapture(
      scenario,
      '/* retireCopyrightReceiptReviewPage */',
      {
        'Node Type': 'ModifyTable',
        Operation: 'Update',
        'Relation Name': 'copyright_notice_email_intakes',
      },
      { capture_index: 4 },
    )
    expect(gatedRelationReads(siblingClean)).toEqual([])

    const unexpectedSibling = makeCapture(
      scenario,
      '/* retireCopyrightReceiptReviewPage */',
      { 'Node Type': 'Index Scan', 'Relation Name': relation },
      { capture_index: 4 },
    )
    expect(() => gatedRelationReads(unexpectedSibling)).toThrow(`unexpectedly reads ${relation}`)
  })
})
