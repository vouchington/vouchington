import type { PlanNode } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

const MAX_SUMMARY_NODES = 24

/**
 * One line per plan node, indented by depth: node type, the index or relation it reads, actual
 * rows (times loops when above one), rows removed by filter, and total cost. A failed plan-shape
 * gate prints this so the log shows the plan the planner chose instead of the one the gate wanted.
 */
export function summarizePlan(plan: unknown): string {
  const root = (plan as { Plan?: PlanNode } | undefined)?.Plan
  if (!root) return '(no plan)'
  const lines: string[] = []
  let omitted = 0
  const visit = (node: PlanNode, depth: number): void => {
    if (lines.length >= MAX_SUMMARY_NODES) {
      omitted++
    } else {
      lines.push(`${'  '.repeat(depth)}${describeNode(node)}`)
    }
    const children = Array.isArray(node.Plans) ? (node.Plans as PlanNode[]) : []
    for (const child of children) visit(child, depth + 1)
  }
  visit(root, 0)
  if (omitted > 0) lines.push(`... ${omitted} more nodes`)
  return lines.join('\n')
}

function describeNode(node: PlanNode): string {
  const target = stringFromUnknown(node['Index Name'] ?? node['Relation Name'] ?? '')
  const parts = [stringFromUnknown(node['Node Type'])]
  if (target) parts.push(target)
  const rows = Number(node['Actual Rows'])
  const loops = Number(node['Actual Loops'])
  if (Number.isFinite(rows))
    parts.push(`rows=${rows}${Number.isFinite(loops) && loops > 1 ? `x${loops}` : ''}`)
  const removed = Number(node['Rows Removed by Filter'])
  if (removed > 0) parts.push(`removedByFilter=${removed}`)
  const cost = Number(node['Total Cost'])
  if (Number.isFinite(cost)) parts.push(`cost=${cost}`)
  return parts.join(' ')
}
