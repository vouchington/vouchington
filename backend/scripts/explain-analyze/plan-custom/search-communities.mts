import { collectPlanNodes, type ExplainResult, processedRows } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

// searchCommunities() (and the single-community getCommunityMetrics() read) used to pay for
// view_community_metrics.post_count by re-scanning the whole posts table once per candidate
// community: view_public_post_eligibility was a top-level `WITH eligible_root_posts AS NOT
// MATERIALIZED (...)` plus two UNION ALL branches, and a subquery carrying a non-empty cteList
// fails is_simple_subquery()/is_simple_union_all() in the planner, so PostgreSQL could not pull
// the view up into the enclosing query. `eligibility.post_id = p.id` was then a join qual between
// two relations rather than a restriction pushable into a subquery RTE, so the whole eligibility
// computation re-executed per candidate post. Captured before-plan for this scenario: the CTE's
// `root_post`/`candidate_post` posts accesses carried no `Index Cond` at all (an unconstrained,
// per-loop Index Scan returning ~99999 rows every time), while every other posts access in the
// same plan did carry one (see #10785).
//
// The fix flattens the view to a single CTE-free, UNION-free SELECT so it pulls up, which turns
// every posts access correlated to a candidate/root post into an ordinary parameterized index
// lookup. Row-count and wall-time assertions are inert here for the same reason
// the trendingCommunities custom check rejects them: this repo's dev/CI database is shared and
// growing, so a fixed row-count/timing threshold stops meaning anything once the seed outgrows
// it. The signal that survives seed scale is plan shape: every `posts` base-relation access must
// carry a non-empty `Index Cond`, either directly or on a Bitmap Index Scan below a Bitmap Heap
// Scan over `posts__default_community_id_idx`. A regressed plan instead shows a `posts` node with
// no constrained lookup — a Seq Scan, an unconstrained bitmap scan, or an unconstrained per-loop
// Index Scan — which is a structural fact about the plan, not a number that decays as the seed
// grows.
const SEARCH_COMMUNITIES_SCENARIOS = new Set([
  'signed-out-community-first',
  'signed-out-community-after',
  'search-communities',
  'search-communities-discovery',
  'search-communities-discovery-after',
  'search-communities-has-list-items',
  'search-communities-member',
  'search-communities-trending',
  'search-communities-trending-after',
  'search-communities-members-after',
  'search-communities-text',
  'search-communities-text-members',
  'search-communities-text-virtual-subscriptions',
  'search-communities-virtual-subscriptions',
  'search-communities-virtual-subscriptions-after',
])
const POSTS_COMMUNITY_ID_INDEX = 'posts__default_community_id_idx'
const MAX_MEMBER_SEARCH_CANDIDATES = 2

export function assertSearchCommunitiesEligibilityIsIndexed(result: ExplainResult): void {
  if (!result.scenario_id || !SEARCH_COMMUNITIES_SCENARIOS.has(result.scenario_id)) return
  // A scenario can capture more than one query; this gate only concerns the metrics join.
  if (!result.query_text.includes('view_community_metrics')) return

  const postsAccesses = collectPlanNodes(result.plan).filter(
    node => baseRelationName(node) === 'posts',
  )
  const hasUnindexedAccess = postsAccesses.some(node => !hasIndexedAccess(node))
  if (postsAccesses.length === 0 || hasUnindexedAccess) {
    throw new Error(
      `${result.name} (${result.scenario_id}) must resolve view_community_metrics.post_count ` +
        'through indexed posts lookups, not a per-candidate rescan',
    )
  }
}

export function assertSearchCommunityMemberCandidates(result: ExplainResult): void {
  if (result.scenario_id !== 'search-communities-member') return
  const memberScans = collectPlanNodes(result.plan).filter(
    node => baseRelationName(node) === 'community_members' && node['Alias'] !== 'cm',
  )
  const candidateReads = memberScans.filter(node =>
    /\buser_id\b/.test(stringFromUnknown(node['Index Cond'] ?? '')),
  )
  const rows = candidateReads.reduce((total, node) => total + processedRows(node), 0)
  if (
    candidateReads.length === 0 ||
    memberScans.some(node => !candidateReads.includes(node)) ||
    rows > MAX_MEMBER_SEARCH_CANDIDATES
  )
    throw new Error(
      `${result.name} must read matching member-community candidates through a user_id index at or below ${MAX_MEMBER_SEARCH_CANDIDATES} rows; observed ${rows}`,
    )
}

type PlanNode = Record<string, unknown>

function baseRelationName(node: PlanNode): string {
  return stringFromUnknown(node['Relation Name'] ?? '').replace(/__(?:default|p_\w+)$/, '')
}

// A Bitmap Heap Scan reports its restriction on a child Bitmap Index Scan. Restrict the accepted
// bitmap form to the community lookup that keeps the metrics join candidate-bound; an arbitrary
// bitmap index (such as post_type) would still permit the former broad scan shape.
function hasIndexedAccess(node: PlanNode): boolean {
  if (stringFromUnknown(node['Node Type'] ?? '') !== 'Bitmap Heap Scan') {
    return Boolean(stringFromUnknown(node['Index Cond'] ?? ''))
  }
  const bitmapPlans = getBitmapPlans(node)
  return bitmapPlans.length > 0 && bitmapPlans.every(isCommunityBoundBitmap)
}

function isCommunityBoundBitmap(value: unknown): boolean {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false
  const node = value as PlanNode
  const nodeType = stringFromUnknown(node['Node Type'] ?? '')
  if (nodeType === 'Bitmap Index Scan') {
    return (
      stringFromUnknown(node['Index Name'] ?? '') === POSTS_COMMUNITY_ID_INDEX &&
      Boolean(stringFromUnknown(node['Index Cond'] ?? ''))
    )
  }

  const plans = getBitmapPlans(node)
  if (nodeType === 'BitmapAnd') return plans.some(isCommunityBoundBitmap)
  if (nodeType === 'BitmapOr') {
    return plans.length > 0 && plans.every(isCommunityBoundBitmap)
  }
  return false
}

function getBitmapPlans(node: PlanNode): unknown[] {
  if (!Array.isArray(node['Plans'])) return []
  return node['Plans'].filter(value => {
    if (value == null || typeof value !== 'object' || Array.isArray(value)) return false
    const nodeType = stringFromUnknown((value as PlanNode)['Node Type'] ?? '')
    return nodeType === 'Bitmap Index Scan' || nodeType === 'BitmapAnd' || nodeType === 'BitmapOr'
  })
}
