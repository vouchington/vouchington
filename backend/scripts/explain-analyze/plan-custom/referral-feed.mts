import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

/** Bound the global walk and require owner and ID seeks on the older range. */
export function assertReferralFeedOwnerWalk(result: ExplainResult): void {
  const drivers: PlanNode[] = []
  const older: PlanNode[] = []
  function visit(value: unknown, limited = false): void {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return
    const node = value as PlanNode
    if (
      node['Relation Name'] === 'user_referral_program_links' &&
      node['Alias'] === 'recent_link'
    ) {
      if (!limited) throw new Error(`${result.name} must stream links without sorting`)
      drivers.push(node)
    }
    if (
      node['Relation Name'] === 'user_referral_program_links' &&
      (node['Alias'] === 'remaining' || node['Alias'] === 'urpl' || node['Alias'] === 'probe')
    )
      older.push(node)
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
    driver['Index Name'] !== 'idx_user_referral_program_links__enabled_id' ||
    driver['Scan Direction'] !== 'Backward'
  )
    throw new Error(`${result.name} must walk the enabled referral link index backwards`)
  if (Number(driver['Actual Rows']) > 1024)
    throw new Error(`${result.name} exceeded the global scan limit`)
  if (
    older.length !== 3 ||
    older.some(node => {
      const seek = stringFromUnknown(node['Index Cond'] ?? '')
      return !/\buser_id\s*=/u.test(seek) || !/\bid\s*</u.test(seek)
    })
  )
    throw new Error(`${result.name} must seek older links by owner and ID`)
  if (
    result.scenario_id?.startsWith('referral-feed-rejected-') &&
    older.some(node => node['Index Name'] !== 'idx_user_referral_program_links__enabled_user_id_id')
  )
    throw new Error(`${result.name} must skip disabled programs in owner seeks`)
  if (result.scenario_id !== 'hostname-exclusion-referral-links' && !/\bid\s*</u.test(condition))
    throw new Error(`${result.name} must put the page cursor in the link Index Cond`)
}
