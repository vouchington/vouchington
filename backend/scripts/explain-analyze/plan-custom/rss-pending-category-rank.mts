import { collectPlanNodes, type ExplainResult, type PlanNode } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

export function assertRssPendingCategoryRankPlan(result: ExplainResult): void {
  const antiJoin = collectPlanNodes(result.plan).find(
    node => node['Node Type'] === 'Nested Loop' && node['Join Type'] === 'Anti',
  )
  const [rank, rejections] = (antiJoin?.Plans ?? []) as PlanNode[]
  if (
    antiJoin?.['Actual Loops'] !== 1 ||
    antiJoin['Join Filter'] !== undefined ||
    rank?.['Index Name'] !== 'idx_rss_feed_item_unmapped_category_counts__rank' ||
    rank['Actual Loops'] !== 1 ||
    rejections?.['Index Name'] !== 'rss_feed_item_category_rejections_pkey' ||
    rejections['Actual Loops'] !== rank['Actual Rows']
  )
    throw new Error(`${result.name} must make one indexed rejection lookup per ranked row`)

  // Only the inner lookup averages its rows across many loops. The single-loop input and
  // output of the anti join give the exact number of rejected rows.
  const rejected = Number(rank['Actual Rows']) - Number(antiJoin['Actual Rows'])
  if (!Number.isInteger(rejected) || rejected < 0 || rejected > 2)
    throw new Error(`${result.name} matched ${rejected} rejections; expected at most 2`)

  if (
    result.capture_index !== 0 &&
    !/ROW\(\(- item_count\), category_text\) >= ROW\(/u.test(stringFromUnknown(rank['Index Cond']))
  )
    throw new Error(`${result.name} must use the full rank cursor as an index bound`)
}
