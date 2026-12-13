import { type PlanNode, processedRows } from '@vouchington/explain-plan'

export function assertAdmissionPenaltyLookup(scenarioId: string, nodes: readonly PlanNode[]): void {
  if (scenarioId !== 'mcp-admission-user') return
  const scans = nodes.filter(node => node['Relation Name'] === 'report_abuse_penalties')
  const [scan] = scans
  if (
    scans.length !== 1 ||
    !scan ||
    scan['Index Name'] !== 'idx_report_abuse_penalties__active' ||
    !/\buser_id = /.test(String(scan['Index Cond'])) ||
    !nodes.some(
      node => node['Node Type'] === 'Limit' && Array.isArray(node.Plans) && node.Plans[0] === scan,
    )
  )
    throw new Error(
      'MCP admission must read idx_report_abuse_penalties__active by user directly under Limit without sorting',
    )

  const rows = processedRows(scan)
  if (rows !== 1) throw new Error(`MCP admission processed ${rows} penalty rows, expected one`)
  // Both plan modes touch three blocks. Allow another tree level and heap visibility work.
  const hits = scan['Shared Hit Blocks']
  const reads = scan['Shared Read Blocks']
  if (typeof hits !== 'number' || typeof reads !== 'number' || hits + reads > 6)
    throw new Error(
      `MCP admission penalty lookup exceeded six shared buffers or omitted counts (hits=${String(hits)}, reads=${String(reads)})`,
    )
}
