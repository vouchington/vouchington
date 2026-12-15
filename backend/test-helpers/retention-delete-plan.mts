import type { ExplainResult } from '@vouchington/explain-plan'

/** Synthetic EXPLAIN capture for the child delete, without running the retention sweep. */
export function captureCommentRetentionDelete(
  ...children: Record<string, unknown>[]
): ExplainResult {
  const scenario = 'hacker-news-retention-deletes-at-cap'
  return {
    name: 'deleteExpiredHackerNewsComments',
    scenario_id: scenario,
    query_text:
      '/* deleteExpiredHackerNewsComments */ DELETE FROM url_hacker_news_comments WHERE url_id = ANY((SELECT $1::uuid[])::uuid[])',
    plan: {
      Plan: {
        'Node Type': 'ModifyTable',
        Operation: 'Delete',
        'Relation Name': 'url_hacker_news_comments',
        Plans: children,
      },
    },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

/** Synthetic totals delete with the supplied UUID page and primary-key probe. */
export function captureTotalsRetentionDelete(page: Record<string, unknown>) {
  const init = { ...page, 'Subplan Name': 'InitPlan 1' }
  const probe = {
    'Node Type': 'Index Scan',
    'Relation Name': 'url_hacker_news_totals',
    'Index Name': 'url_hacker_news_totals_pkey',
    'Index Cond': '(url_id = ANY ((InitPlan 1).col1))',
  }
  const target = {
    'Node Type': 'ModifyTable',
    Operation: 'Delete',
    'Relation Name': 'url_hacker_news_totals',
    Plans: [init, probe],
  }
  const result: ExplainResult = {
    name: 'deleteExpiredHackerNewsTotals',
    scenario_id: 'hacker-news-retention-deletes-at-cap',
    query_text:
      '/* deleteExpiredHackerNewsTotals */ DELETE FROM url_hacker_news_totals WHERE url_id = ANY(ARRAY(SELECT unnest($1::uuid[]) LIMIT $2))',
    plan: { Plan: target },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
  return { result, reads: [target, probe] }
}
