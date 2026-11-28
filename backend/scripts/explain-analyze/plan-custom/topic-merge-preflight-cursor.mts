import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'

const COMPATIBILITY_PROBES = [
  {
    index: 'idx_user_referral_program_links__topic__id',
    column: 'referral_program_topic_id',
    key: 'id',
  },
  {
    index: 'idx_indvdl_rwrds_prgrm_pnt_vltns__topic_individual',
    column: 'rewards_program_topic_id',
    key: 'individual_id',
  },
  {
    index: 'retailer_countries_pkey',
    column: 'retailer_topic_id',
    key: 'country_id',
  },
  {
    index: 'referral_program_topic_link_validation_rule_sets_pkey',
    column: 'referral_program_topic_id',
    key: 'referral_program_link_validation_rule_set_id',
  },
] as const

function isOrderedIndexScan(node: Record<string, unknown>): boolean {
  return node['Node Type'] === 'Index Only Scan' || node['Node Type'] === 'Index Scan'
}

export function assertTopicMergeCompatibilityCursorSeek(result: ExplainResult): void {
  const index = result.capture_index ?? 0
  const probe = COMPATIBILITY_PROBES[Math.floor(index / 2)]
  if (!probe)
    throw new Error(`${result.name} has unexpected compatibility capture_index ${String(index)}`)
  const isContinuation = index % 2 === 1
  const columnPattern = new RegExp(`\\b${probe.column}\\s*=`)
  const keyPattern = new RegExp(`\\b${probe.key}\\s*>\\s*`)
  const matches = collectPlanNodes(result.plan).some(
    node =>
      isOrderedIndexScan(node) &&
      node.Alias !== 'd' &&
      node['Index Name'] === probe.index &&
      typeof node['Index Cond'] === 'string' &&
      columnPattern.test(node['Index Cond']) &&
      (!isContinuation ||
        (keyPattern.test(node['Index Cond']) && !/\bROW\s*\(/i.test(node['Index Cond']))) &&
      typeof node.Filter !== 'string',
  )
  if (!matches)
    throw new Error(
      isContinuation
        ? `${result.name} must seek ${probe.column} and ${probe.key} > cursor in ${probe.index} without a ROW() comparison or residual filter`
        : `${result.name} must scan ${probe.column} in ${probe.index} without a residual filter`,
    )
}

export function assertTopicMergePriorityCursorSeek(result: ExplainResult): void {
  const index = result.capture_index ?? 0
  if (index < 0 || index > 3)
    throw new Error(`${result.name} has unexpected priority capture_index ${String(index)}`)
  const isSingleKey = index >= 2
  const isContinuation = index % 2 === 1
  if (isSingleKey) {
    const matches = collectPlanNodes(result.plan).some(
      node =>
        isOrderedIndexScan(node) &&
        node['Index Name'] === 'topics_pkey' &&
        typeof node['Index Cond'] === 'string' &&
        /\bid\s*=\s*ANY\s*\(/i.test(node['Index Cond']) &&
        (!isContinuation ||
          (/\bid\s*>\s*/.test(node['Index Cond']) && !/\bROW\s*\(/i.test(node['Index Cond']))) &&
        typeof node.Filter !== 'string',
    )
    if (!matches)
      throw new Error(
        isContinuation
          ? `${result.name} must seek id = ANY(...) and id > cursor in topics_pkey without a ROW() comparison or residual filter`
          : `${result.name} must scan id = ANY(...) in topics_pkey without a residual filter`,
      )
    return
  }
  const matches = collectPlanNodes(result.plan).some(
    node =>
      isOrderedIndexScan(node) &&
      node['Index Name'] === 'relation__topic__category__topic_pkey' &&
      typeof node['Index Cond'] === 'string' &&
      /\bsubject_id\s*=\s*ANY\s*\(/i.test(node['Index Cond']) &&
      (!isContinuation ||
        /\bROW\s*\(\s*subject_id\s*,\s*object_id\s*\)\s*>\s*ROW\s*\(/i.test(node['Index Cond'])) &&
      typeof node.Filter !== 'string',
  )
  if (!matches)
    throw new Error(
      isContinuation
        ? `${result.name} must seek subject_id = ANY(...) and ROW(subject_id, object_id) > ROW(...) in relation__topic__category__topic_pkey without a residual filter`
        : `${result.name} must scan subject_id = ANY(...) in relation__topic__category__topic_pkey without a residual filter`,
    )
}
