import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'

// All-eligible page at limit=25, rawBudget=250 stops via WindowAgg Run Condition at row 27
// (~327 shared hits vs 3,004 when hydrating all 250 rawBudget rows). 700 is a ~2x guard.
const ELIGIBLE_RAW_BUDGET_MAX_SHARED_BUFFERS = 700

export function assertRssDispatchEligibleRawBudgetBuffers(result: ExplainResult): void {
  const [root] = collectPlanNodes(result.plan)
  const hits = root?.['Shared Hit Blocks']
  const reads = root?.['Shared Read Blocks']
  if (typeof hits !== 'number' || typeof reads !== 'number') {
    throw new Error(`${result.name} must report shared buffers for the RSS dispatch lane walk`)
  }
  const total = hits + reads
  if (total > ELIGIBLE_RAW_BUDGET_MAX_SHARED_BUFFERS) {
    throw new Error(
      `${result.name} accessed ${total} shared buffers; expected at most ${ELIGIBLE_RAW_BUDGET_MAX_SHARED_BUFFERS}`,
    )
  }
}
