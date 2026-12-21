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
            'Index Name': 'idx_user_referral_program_links__user_id__foreign_key',
            'Scan Direction': 'Forward',
            'Actual Rows': 1,
            'Actual Loops': 1,
            'Index Cond': '((user_id = ANY ($2)) AND (id < $1))',
            ...changes,
          },
        ],
      },
    },
  }
}

describe('referral feed owner lookup', () => {
  it('accepts a single owner-set lookup under the sort', () => {
    const sorted = result()
    const root = sorted.plan as { Plan: Record<string, unknown> }
    root.Plan = { 'Node Type': 'Sort', Plans: [root.Plan] }
    expect(() => assertReferralFeedOwnerWalk(sorted)).not.toThrow()
  })

  it('rejects one index lookup per follow', () => {
    expect(() => assertReferralFeedOwnerWalk(result({ 'Actual Loops': 500 }))).toThrow(
      'one index scan',
    )
  })

  it('accepts a terminal cursor that reaches the end of the primary key', () => {
    expect(() =>
      assertReferralFeedOwnerWalk(
        result({ 'Index Cond': '(id < $1)', 'Actual Rows': 0 }, 'referral-feed-terminal'),
      ),
    ).not.toThrow()
  })

  it('rejects a global ID walk even if it returns few rows', () => {
    expect(() => assertReferralFeedOwnerWalk(result({ 'Index Cond': '(id < $1)' }))).toThrow(
      'followed owner',
    )
  })

  it('requires a cursor in the owner index only for subsequent pages', () => {
    const ownerOnly = { 'Index Cond': '(user_id = ANY ($2))' }
    expect(() => assertReferralFeedOwnerWalk(result(ownerOnly))).toThrow('Index Cond')
    expect(() =>
      assertReferralFeedOwnerWalk(result(ownerOnly, 'hostname-exclusion-referral-links')),
    ).not.toThrow()
  })
})
