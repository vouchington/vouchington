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
            Alias: 'recent_link',
            'Index Name': 'idx_user_referral_program_links__enabled_id',
            'Scan Direction': 'Backward',
            'Actual Rows': 1,
            'Actual Loops': 1,
            'Index Cond': '(id < $1)',
            ...changes,
          },
          ...['urpl', 'remaining', 'probe'].map(alias => ({
            'Relation Name': 'user_referral_program_links',
            Alias: alias,
            'Index Cond': '(user_id = $2 AND id < $3)',
          })),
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

  it('rejects owner seeks that filter disabled programs after scanning', () => {
    expect(() =>
      assertReferralFeedOwnerWalk(result({}, 'referral-feed-rejected-10000-empty')),
    ).toThrow('skip disabled programs')
  })

  it('rejects walking beyond the global limit', () => {
    expect(() => assertReferralFeedOwnerWalk(result({ 'Actual Rows': 1025 }))).toThrow(
      'global scan limit',
    )
  })

  it('rejects global scans for the older range', () => {
    const plan = result()
    const root = plan.plan as { Plan: { Plans: Record<string, unknown>[] } }
    root.Plan.Plans[1]!['Index Cond'] = '(id < $3)'
    expect(() => assertReferralFeedOwnerWalk(plan)).toThrow('by owner and ID')
  })

  it('requires a cursor only for subsequent pages', () => {
    const first = { 'Index Cond': '' }
    expect(() => assertReferralFeedOwnerWalk(result(first))).toThrow('Index Cond')
    expect(() =>
      assertReferralFeedOwnerWalk(result(first, 'hostname-exclusion-referral-links')),
    ).not.toThrow()
  })
})
