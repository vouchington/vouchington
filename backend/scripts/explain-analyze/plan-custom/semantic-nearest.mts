import { collectPlanNodes, type ExplainResult, processedRows } from '@vouchington/explain-plan'
import { baseRelationName } from '../plan-nodes.mts'

export function assertBoundedSemanticNearestPlan(
  result: ExplainResult,
  options: {
    scenarioId: string
    relation: string
    limit: number
    maxProcessed?: number
    lateral?: boolean
    requireDistanceFilter?: boolean
  },
): void {
  if (result.scenario_id !== options.scenarioId) return
  const maxProcessed = options.maxProcessed ?? options.limit
  const nodes = collectPlanNodes(result.plan)
  const candidate = nodes.find(node => node['Subplan Name'] === 'CTE semantic_nearest')
  const candidateNodes = candidate ? collectPlanNodes(candidate) : []
  const limitNode = options.lateral
    ? candidateNodes.find(node => node['Node Type'] === 'Limit')
    : candidate?.['Node Type'] === 'Limit'
      ? candidate
      : undefined
  if (
    !candidate ||
    !limitNode ||
    Number(candidate['Actual Rows']) > options.limit ||
    Number(limitNode['Actual Rows']) > options.limit
  ) {
    throw new Error(`${result.name} must materialize a bounded semantic_nearest prefix`)
  }
  const orderedVectorScans = collectPlanNodes(limitNode).filter(
    node =>
      node['Node Type'] === 'Index Scan' &&
      typeof node['Index Name'] === 'string' &&
      node['Index Name'].includes('gemini_embedding_2_embedding') &&
      typeof node['Order By'] === 'string' &&
      node['Order By'].includes('gemini_embedding_2_embedding') &&
      node['Order By'].includes('<=>'),
  )
  if (orderedVectorScans.length === 0) {
    throw new Error(
      `${result.name} (${result.plan_cache_mode ?? 'auto'}) must use the HNSW embedding index inside semantic_nearest`,
    )
  }
  if (
    options.requireDistanceFilter &&
    orderedVectorScans.some(
      node =>
        typeof node.Filter !== 'string' ||
        !/gemini_embedding_2_embedding\s*<=>[^<>]*\)\s*<\s*(?:\(?['\d]|\$)/.test(node.Filter),
    )
  ) {
    throw new Error(`${result.name} must apply the distance cutoff below the candidate Limit`)
  }
  const unboundedScan = nodes.some(
    node =>
      baseRelationName(node) === options.relation &&
      ['Seq Scan', 'Bitmap Heap Scan'].includes(String(node['Node Type'])),
  )
  if (unboundedScan) {
    throw new Error(
      `${result.name} must not fall back to a seq or bitmap scan on ${options.relation}`,
    )
  }
  const processed = nodes
    .filter(node => baseRelationName(node) === options.relation)
    .reduce((sum, node) => sum + processedRows(node), 0)
  if (processed > maxProcessed) {
    throw new Error(
      `${result.name} processed ${processed} rows from ${options.relation}; expected at most ${maxProcessed}`,
    )
  }
}
