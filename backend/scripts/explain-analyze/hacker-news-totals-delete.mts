import { collectPlanNodes, type PlanNode } from '@vouchington/explain-plan'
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

export function isUuidPage(init: PlanNode | undefined, query: string, name: string): boolean {
  if (name !== hackerNewsTotalsDelete.deleteByUuidPage)
    return (
      init?.['Node Type'] === 'Result' &&
      init.Plans === undefined &&
      query.endsWith('ANY((SELECT $1::uuid[])::uuid[])')
    )
  // Only totals are unique by URL. Their delete limits the supplied IDs to the locked page size.
  const [limit, project, result, extra] = collectPlanNodes(init)
  return (
    limit?.['Node Type'] === 'Limit' &&
    project?.['Node Type'] === 'ProjectSet' &&
    result?.['Node Type'] === 'Result' &&
    !extra &&
    query.endsWith('ANY(ARRAY(SELECT unnest($1::uuid[]) LIMIT $2))')
  )
}
