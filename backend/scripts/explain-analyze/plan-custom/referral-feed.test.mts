import type { ExplainResult } from '@vouchington/explain-plan'
import { describe, expect, it } from 'vitest'
import { assertReferralFeedOwnerWalk } from './referral-feed.mts'

function result(
  changes: Record<string, unknown> = {},
  scenario = 'referral-feed-after',
): ExplainResult {
  return {
    name: 'getReferralLinksFeed',
    scenario_id: scenario,
    // ast-grep-ignore: no-sql-in-backend-tests -- synthetic ExplainResult fixture for custom plan-gate unit test
    query_text: 'SELECT id FROM user_referral_program_links',
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
    plan: {
      Plan: {
        'Node Type': 'Limit',
        Plans: [
          {
            'Node Type': 'Index Scan',
            'Relation Name': 'user_referral_program_links',
            Alias: 'urpl',
            'Index Name': 'user_referral_program_links_pkey',
            'Scan Direction': 'Backward',
            'Actual Rows': 1,
            'Actual Loops': 1,
            Filter: '(ANY (user_id = (hashed SubPlan 2).col1)) IS TRUE',
            'Index Cond': '(id < $1)',
            ...changes,
          },
        ],
      },
    },
  }
}

describe('referral feed owner lookup', () => {
  it('accepts a streaming cursor walk', () => {
    expect(() => assertReferralFeedOwnerWalk(result())).not.toThrow()
  })

  it('rejects sorting link histories before the limit', () => {
    const sorted = result()
    const root = sorted.plan as { Plan: { Plans: unknown[] } }
    root.Plan.Plans = [{ 'Node Type': 'Sort', Plans: root.Plan.Plans }]
    expect(() => assertReferralFeedOwnerWalk(sorted)).toThrow('without sorting')
  })

  it('rejects one index lookup per follow', () => {
    expect(() => assertReferralFeedOwnerWalk(result({ 'Actual Loops': 500 }))).toThrow(
      'one index scan',
    )
  })

  it('rejects an unordered owner lookup', () => {
    expect(() => assertReferralFeedOwnerWalk(result({ 'Scan Direction': 'Forward' }))).toThrow(
      'backwards',
    )
  })

  it('requires follow membership on the scan', () => {
    expect(() => assertReferralFeedOwnerWalk(result({ Filter: '' }))).toThrow('hashed subplan')
  })

  it('requires a cursor only for subsequent pages', () => {
    const first = { 'Index Cond': '' }
    expect(() => assertReferralFeedOwnerWalk(result(first))).toThrow('Index Cond')
    expect(() =>
      assertReferralFeedOwnerWalk(result(first, 'hostname-exclusion-referral-links')),
    ).not.toThrow()
  })
})
