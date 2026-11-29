import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

export function assertRssPendingCategoryRankPlan(result: ExplainResult): void {
  const rank = collectPlanNodes(result.plan).find(
    node => node['Index Name'] === 'idx_rss_feed_item_unmapped_category_counts__rank',
  )
  if (
    rank?.['Actual Loops'] !== 1 ||
    (rank['Node Type'] !== 'Index Scan' && rank['Node Type'] !== 'Index Only Scan')
  )
    throw new Error(`${result.name} must scan the pending rank index once`)

  if (
    result.capture_index !== 0 &&
    !/ROW\(\(- item_count\), category_text\) >= ROW\(/u.test(stringFromUnknown(rank['Index Cond']))
  )
    throw new Error(`${result.name} must use the full rank cursor as an index bound`)
}
