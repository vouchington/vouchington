import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

/** The global merge can sort, but each owner lookup must seek directly to its cursor. */
export function assertReferralFeedOwnerWalk(result: ExplainResult): void {
  const drivers: PlanNode[] = []
  function visit(value: unknown): void {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return
    const node = value as PlanNode
    if (node['Relation Name'] === 'user_referral_program_links' && node['Alias'] === 'urpl')
      drivers.push(node)
    if (Array.isArray(node['Plans'])) for (const child of node['Plans']) visit(child)
    visit(node['Plan'])
  }
  visit(result.plan)
  const driver = drivers[0]
  const condition = stringFromUnknown(driver?.['Index Cond'] ?? '')
  if (
    drivers.length !== 1 ||
    !driver ||
    !/\buser_id\s*=\s*followed_user\.object_id\b/u.test(condition)
  )
    throw new Error(`${result.name} must seek by followed owner in the referral link index`)
  if (result.scenario_id !== 'hostname-exclusion-referral-links' && !/\bid\s*</u.test(condition))
    throw new Error(`${result.name} must put the page cursor in the owner Index Cond`)
}
