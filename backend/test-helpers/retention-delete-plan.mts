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
