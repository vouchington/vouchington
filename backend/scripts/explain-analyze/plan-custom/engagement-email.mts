import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'
import { baseRelationName } from '../plan-nodes.mts'

/** Even empty membership or contact lookups cost work when the private profile view is used. */
export function assertEngagementEmailEligibility(result: ExplainResult): void {
  for (const node of collectPlanNodes(result.plan)) {
    if (!node['Relation Name'] || node['Actual Loops'] === 0) continue
    const relation = baseRelationName(node)
    if (relation !== 'users' && relation !== 'user_suspensions')
      throw new Error(`${result.name} read unrelated relation ${relation} for email eligibility`)
  }
}
