import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'

/** PostgreSQL's execution-root counters already include the work of its descendants. */
export function sharedBuffers(root: PlanNode): number {
  return Number(root['Shared Hit Blocks'] ?? 0) + Number(root['Shared Read Blocks'] ?? 0)
}

export function planRoot(result: ExplainResult): PlanNode {
  return (result.plan as { Plan: PlanNode }).Plan
}

export function buffersPerReturnedRow(result: ExplainResult): number {
  const root = planRoot(result)
  // Empty reads and writes without RETURNING still have a budget.
  return sharedBuffers(root) / Math.max(1, Number(root['Actual Rows'] ?? 0))
}
