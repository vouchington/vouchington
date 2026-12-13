import { describe, expect, it } from 'vitest'
import type { ExplainResult } from '@vouchington/explain-plan'
import { assertAnalyzablePlan } from './plan-gates.mts'
import { checkShareWalk } from './plan-custom/rss-share-backlog.mts'

const scenario = 'rss-feed-item-feed-share-backlog'
const share = {
  'Node Type': 'Index Scan',
  'Relation Name': 'rss_feed_item_feed_shares__default',
  'Index Name': 'rss_feed_item_feed_shares__def_recipient_user_id_sort_at_id_idx',
  'Index Cond': '((recipient_user_id = $1) AND (sort_at >= $2))',
  'Actual Rows': 5_001,
  'Actual Loops': 1,
}
const direct = {
  'Node Type': 'Index Scan',
  'Relation Name': 'rss_feed_items__default',
  Alias: 'feed_item_1',
  'Actual Rows': 5_000,
  'Actual Loops': 1,
}

function capture(filtered: number): ExplainResult {
  return {
    scenario_id: scenario,
    name: 'getRssFeedItemFeedIds',
    query_text: '',
    plan: {
      Plan: {
        'Node Type': 'Limit',
        'Actual Loops': 1,
        'Actual Rows': 26,
        Plans: [direct, { ...share, 'Rows Removed by Filter': filtered }],
      },
    },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

describe('RSS share backlog', () => {
  it('allows one merge lookahead but counts rejected driver rows in the capture gate', () => {
    expect(() => assertAnalyzablePlan(capture(0))).not.toThrow()
    expect(() => assertAnalyzablePlan(capture(1))).toThrow('10002 driver rows')
  })

  it('checks the executed recipient walk even when an unused branch has the ordered index', () => {
    const result = capture(0)
    expect(() => checkShareWalk(result, [share])).not.toThrow()
    expect(() =>
      checkShareWalk(result, [
        { ...share, 'Actual Loops': 0 },
        { ...share, 'Index Name': 'rss_feed_item_feed_shares__default_pkey' },
      ]),
    ).toThrow('must walk shares')
  })
})
