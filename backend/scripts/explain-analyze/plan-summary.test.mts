import type { ExplainResult } from '@vouchington/explain-plan'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { summarizePlan } from './plan-summary.mts'

// listUserMemberCommunities when the planner walks community_members_pkey instead of a user_id
// index (#7168), abridged to the fields the summary reads.
const pkeyWalkPlan = {
  Plan: {
    'Node Type': 'Nested Loop',
    'Total Cost': 317.89,
    'Actual Rows': 26,
    'Actual Loops': 1,
    Plans: [
      {
        'Node Type': 'Limit',
        'Total Cost': 129.81,
        'Actual Rows': 26,
        'Actual Loops': 1,
        Plans: [
          {
            'Node Type': 'Index Scan',
            'Relation Name': 'community_members',
            'Index Name': 'community_members_pkey',
            'Total Cost': 2401.51,
            'Actual Rows': 26,
            'Actual Loops': 1,
            'Rows Removed by Filter': 4,
          },
        ],
      },
      {
        'Node Type': 'Index Scan',
        'Relation Name': 'community_members',
        'Index Name': 'community_members_pkey',
        'Total Cost': 8.15,
        'Actual Rows': 1,
        'Actual Loops': 26,
      },
    ],
  },
}

describe('summarizePlan', () => {
  it('prints node types, index names, actual rows and filter removals compactly', () => {
    expect(summarizePlan(pkeyWalkPlan)).toBe(
      [
        'Nested Loop rows=26 cost=317.89',
        '  Limit rows=26 cost=129.81',
        '    Index Scan community_members_pkey rows=26 removedByFilter=4 cost=2401.51',
        '  Index Scan community_members_pkey rows=1x26 cost=8.15',
      ].join('\n'),
    )
  })

  it('caps a large plan and reports how many nodes it left out', () => {
    let plan: Record<string, unknown> = { 'Node Type': 'Result', 'Actual Rows': 1 }
    for (let depth = 0; depth < 30; depth++) plan = { 'Node Type': 'Limit', Plans: [plan] }
    const lines = summarizePlan({ Plan: plan }).split('\n')
    expect(lines).toHaveLength(25)
    expect(lines.at(-1)).toBe('... 7 more nodes')
  })

  it('names a missing plan', () => {
    expect(summarizePlan(undefined)).toBe('(no plan)')
  })
})

describe('plan gate failure message', () => {
  afterEach(() => {
    vi.resetModules()
  })

  it('shows the plan it got when a required index is missing', async () => {
    vi.resetModules()
    const { assertRequiredPlanShape } = await import('./plan-gates.mts')
    const { registerScenarioContract } = await import('./plan-expectations.mts')
    registerScenarioContract('deleted-parent-member-communities', {
      expectations: [
        { kind: 'usesIndexes', indexes: ['idx_community_members__user_id_desc'], anyOf: true },
      ],
    })
    const result: ExplainResult = {
      name: 'listUserMemberCommunities:force_custom_plan',
      scenario_id: 'deleted-parent-member-communities',
      query_text: '/* listUserMemberCommunities */',
      plan: pkeyWalkPlan,
      execution_time_ms: 1,
      planning_time_ms: 1,
      timestamp: '2026-01-01T00:00:00.000Z',
    }
    expect(() => assertRequiredPlanShape(result)).toThrow(
      /must use one of index\(es\) idx_community_members__user_id_desc\nPlan it got:\nNested Loop rows=26 cost=317.89\n {2}Limit[^]*Index Scan community_members_pkey rows=26 removedByFilter=4/,
    )
  })
})
