import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

/** Follow membership must filter a single streaming ID walk. */
export function assertReferralFeedOwnerWalk(result: ExplainResult): void {
  const drivers: PlanNode[] = []
  function visit(value: unknown, limited = false): void {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return
    const node = value as PlanNode
    if (node['Relation Name'] === 'user_referral_program_links' && node['Alias'] === 'urpl') {
      if (!limited) throw new Error(`${result.name} must stream links without sorting`)
      drivers.push(node)
    }
    const type = node['Node Type']
    const underLimit =
      type === 'Limit' || (limited && type !== 'Sort' && type !== 'Incremental Sort')
    if (Array.isArray(node['Plans'])) for (const child of node['Plans']) visit(child, underLimit)
    visit(node['Plan'])
  }
  visit(result.plan)
  const driver = drivers[0]
  const condition = stringFromUnknown(driver?.['Index Cond'] ?? '')
  if (drivers.length !== 1 || !driver || Number(driver['Actual Loops']) !== 1)
    throw new Error(`${result.name} must read referral links in one index scan`)
  if (
    driver['Index Name'] !== 'user_referral_program_links_pkey' ||
    driver['Scan Direction'] !== 'Backward'
  )
    throw new Error(`${result.name} must walk the referral link primary key backwards`)
  if (!stringFromUnknown(driver['Filter'] ?? '').includes('hashed SubPlan'))
    throw new Error(`${result.name} must filter owners with a hashed subplan`)
  if (result.scenario_id !== 'hostname-exclusion-referral-links' && !/\bid\s*</u.test(condition))
    throw new Error(`${result.name} must put the page cursor in the link Index Cond`)
}
