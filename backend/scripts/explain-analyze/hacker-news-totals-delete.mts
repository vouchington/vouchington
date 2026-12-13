import type { PlanExpectation } from './plan-expectations.mts'

/** The locked selector and the delete are the only two permitted reads of totals. */
export const hackerNewsTotalsDelete = {
  kind: 'boundedIndexRead',
  relation: 'url_hacker_news_totals',
  index: 'url_hacker_news_totals_pkey',
  keys: ['url_id'],
  lockedPage: {
    name: 'selectExpiredHackerNewsReferences',
    index: 'idx_url_hacker_news_totals__looked_up_at__url_id',
    keys: ['looked_up_at', 'url_id'],
  },
  deleteByUuidPage: 'deleteExpiredHackerNewsTotals',
} as const satisfies PlanExpectation
