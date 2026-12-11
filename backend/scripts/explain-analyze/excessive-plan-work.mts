import {
  collectPlanNodes,
  type ExplainResult,
  getExplainResultIdentity,
  type PlanNode,
} from '@vouchington/explain-plan'
import { parentRelationName } from './plan-analysis-options.mts'
import { planRoot } from './plan-work.mts'
import { SEQ_SCAN_BASELINE } from './seq-scan-baseline.mts'
import type { ProbedExplainResult } from './seq-scan-ties.mts'

const LARGE_SCAN_ROWS = 10_000
const LARGE_OPERATOR_INPUT = 25_000
const SELECTIVE_SCAN_RATIO = 20
const OPERATOR_TO_OUTPUT_RATIO = 100

// Existing whole-input work observed in both passes of hosted runs 48513709105 and
// 48523449621. Keep the allowance on the operation and its source; the buffer gate still applies.
// https://github.com/vouchington/vouchington/issues/7665
const EXISTING_WORK: Readonly<Record<string, readonly string[]>> = {
  'topic-search-best|0|buildTopicSearchQuery': [
    'sorted:topic_metrics',
    'hashed:topic_metrics',
    'sorted:topics',
  ],
  'topic-search-text|0|buildTopicSearchQuery': ['sorted:topics'],
  'engagement-follow-topics|0|getFollowTopicsRecipients': ['hashed:users'],
  'engagement-post-referral-link|0|getPostReferralLinkRecipients': ['hashed:users'],
  'engagement-follow-news-sources|0|getFollowNewsSourcesRecipients': ['hashed:users'],
  'ai-usage-totals-page|0|getCommunityAiCostTotals': ['hashed:ai_usage_records'],
  'search-communities-has-list-items|0|searchCommunities:has-list-items': [
    'scanned:community_list_topics',
  ],
  'community-pending-reports-cap-severity|0|listCommunityPendingModerationReports': [
    'scanned:communities',
  ],
  'community-pending-reports-cap-severity|2|listCommunityPendingModerationReports': [
    'scanned:communities',
  ],
  'community-pending-reports-cap-created_at_desc|0|listCommunityPendingModerationReports': [
    'scanned:communities',
  ],
  'community-pending-reports-cap-created_at_desc|2|listCommunityPendingModerationReports': [
    'scanned:communities',
  ],
  'hacker-news-post-card-sidecars-at-cap|1|getHackerNewsTotalsByUrlIds': ['scanned:urls'],
  'hacker-news-post-card-sidecars-at-cap|2|getHackerNewsTotalsByUrlIds': ['scanned:urls'],
  'hacker-news-post-card-sidecars-at-cap|3|getHackerNewsTotalsByUrlIds': ['scanned:urls'],
  'hacker-news-post-card-sidecars-at-cap|4|getHackerNewsTotalsByUrlIds': ['scanned:urls'],
  'hacker-news-post-card-sidecars-at-cap|5|getHackerNewsTotalsByUrlIds': ['scanned:urls'],
  'moderation-clusters-pending-asc-first|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
  'moderation-clusters-pending-asc-after|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
  'moderation-clusters-pending-asc-before|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
  'moderation-clusters-pending-desc-first|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
  'moderation-clusters-pending-desc-after|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
  'moderation-clusters-pending-desc-before|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
  'moderation-clusters-pending-hot|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
  'moderation-clusters-pending-same-key-after|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
  'moderation-clusters-pending-same-key-before|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
  'moderation-clusters-pending-hot-capped|0|listClusteredModerationReports:clusters': [
    'scanned:communities',
  ],
}

function rowsPerLoop(node: PlanNode): number {
  return Number(node['Actual Rows'] ?? 0)
}

function selectiveScanRows(node: PlanNode): number | undefined {
  if (node['Node Type'] !== 'Seq Scan' || !node['Actual Loops']) return undefined
  const returned = rowsPerLoop(node)
  const discarded = Number(node['Rows Removed by Filter'] ?? 0)
  const scanned = returned + discarded
  if (scanned < LARGE_SCAN_ROWS || discarded < SELECTIVE_SCAN_RATIO * returned) return undefined
  return scanned
}

export function getSelectiveScanRelations(result: ExplainResult): string[] {
  return collectPlanNodes(result.plan).flatMap(node => {
    const relation = node['Relation Name']
    return typeof relation === 'string' && selectiveScanRows(node) !== undefined
      ? [parentRelationName(relation)]
      : []
  })
}

function outerInput(node: PlanNode): PlanNode | undefined {
  const children = Array.isArray(node.Plans) ? (node.Plans as PlanNode[]) : []
  return children.find(child => child['Parent Relationship'] === 'Outer')
}

function scanFindings(
  result: ProbedExplainResult,
  nodes: readonly PlanNode[],
): Map<string, number> {
  const identity = getExplainResultIdentity(result)
  const knownScans = SEQ_SCAN_BASELINE[identity] ?? []
  const cost = Number(planRoot(result)['Total Cost'] ?? 0)
  const alternative = result.no_seq_scan_total_cost
  const findings = new Map<string, number>()
  for (const node of nodes) {
    const name = node['Relation Name']
    const scanned = selectiveScanRows(node)
    if (typeof name !== 'string' || scanned === undefined) continue
    const relation = parentRelationName(name)
    if (knownScans.includes(relation)) continue
    // A scan can pass when the probe finds a comparable index path.
    if (alternative !== undefined && alternative >= cost / 2) continue
    const key = `scanned:${relation}`
    findings.set(key, Math.max(findings.get(key) ?? 0, scanned))
  }
  return findings
}

function operatorFindings(result: ExplainResult, nodes: readonly PlanNode[]): Map<string, number> {
  const root = planRoot(result)
  const output = Math.max(1, rowsPerLoop(root))
  const minimumInput = Math.max(LARGE_OPERATOR_INPUT, output * OPERATOR_TO_OUTPUT_RATIO)
  const findings = new Map<string, number>()
  for (const node of nodes) {
    const type = node['Node Type']
    const operation =
      type === 'Sort'
        ? 'sorted'
        : type === 'Hash' || (type === 'Aggregate' && node.Strategy === 'Hashed')
          ? 'hashed'
          : undefined
    if (!operation || !node['Actual Loops']) continue
    const input = outerInput(node)
    if (!input || rowsPerLoop(input) < minimumInput) continue
    for (const scan of collectPlanNodes({ Plan: input })) {
      const relation = scan['Relation Name']
      const scanType = scan['Node Type']
      const readsRelation =
        scanType === 'Seq Scan' ||
        ((scanType === 'Index Scan' || scanType === 'Index Only Scan') && !scan['Index Cond'])
      if (
        typeof relation !== 'string' ||
        !scan['Actual Loops'] ||
        !readsRelation ||
        rowsPerLoop(scan) < minimumInput ||
        rowsPerLoop(scan) < rowsPerLoop(input) * 0.9
      )
        continue
      const key = `${operation}:${parentRelationName(relation)}`
      findings.set(key, Math.max(findings.get(key) ?? 0, rowsPerLoop(input)))
    }
  }
  return findings
}

function findExcessivePlanWork(result: ExplainResult): Map<string, number> {
  const nodes = collectPlanNodes(result.plan)
  const name = result.name.replace(/:force_(?:custom|generic)_plan$/, '')
  const known = EXISTING_WORK[`${result.scenario_id}|${result.capture_index}|${name}`] ?? []
  const work = new Map([...scanFindings(result, nodes), ...operatorFindings(result, nodes)])
  for (const key of known) work.delete(key)
  return work
}

export function assertNoExcessivePlanWork(
  results: readonly ExplainResult[],
  repeatedResults: readonly ExplainResult[],
): void {
  const repeated = new Map(
    repeatedResults.map(result => [
      getExplainResultIdentity(result),
      findExcessivePlanWork(result),
    ]),
  )
  const failures = results.flatMap(result => {
    const identity = getExplainResultIdentity(result)
    const second = repeated.get(identity)
    return [...findExcessivePlanWork(result)].flatMap(([finding, firstRows]) => {
      const repeatedRows = second?.get(finding)
      return repeatedRows === undefined
        ? []
        : [`${identity} ${finding} (${firstRows} and ${repeatedRows} rows per execution)`]
    })
  })
  if (failures.length) throw new Error(`EXPLAIN found excessive plan work:\n${failures.join('\n')}`)
}
