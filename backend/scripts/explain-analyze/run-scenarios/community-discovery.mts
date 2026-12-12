import assert from 'node:assert/strict'
import { registerScenarioContract } from '../plan-expectations.mts'
import { searchCommunities } from '../run-services.mts'
import { runAndCapture } from '../run-support.mts'

const LIMIT = 25
const rankings = {
  discovery: {
    relation: 'mv_community_search_counts',
    index: 'idx_mv_community_search_counts__discovery',
    key: 'idx_mv_community_search_counts__community_id',
    first: 'search-communities-discovery',
    next: 'search-communities-discovery-after',
  },
  trending: {
    relation: 'mv_trending_communities',
    index: 'idx_mv_trending_communities__ranking',
    key: 'idx_mv_trending_communities__id',
    first: 'search-communities-trending',
    next: 'search-communities-trending-after',
  },
} as const

/** The cursor carries the public count or score. Its private rank needs one key lookup. */
export async function runCommunityDiscoveryScenarios(): Promise<void> {
  for (const sort of ['discovery', 'trending'] as const) {
    const { relation, index, key, first, next } = rankings[sort]
    const options = { sort, limit: LIMIT }
    const page = await searchCommunities(options)
    const after = page.page_info.end_cursor
    assert.ok(page.page_info.has_next_page && after)
    const firstIds = page.results.map(row => row.id)
    assert.equal(firstIds.length, LIMIT)
    for (const scenario of [first, next]) {
      const continuation = scenario === next
      // Discovery also seeks the newest snapshot key to include newly created communities.
      const probes = Number(sort === 'discovery') + Number(continuation)
      registerScenarioContract(scenario, {
        expectations: [
          { kind: 'usesIndexes', indexes: [index], maxRows: LIMIT + 1, noSort: true },
          ...(probes ? [{ kind: 'usesIndexes' as const, indexes: [key], maxRows: probes }] : []),
          { kind: 'maxProcessedRows', relation, max: LIMIT + 1 + probes },
          { kind: 'noSeqScan', relation: 'communities' },
          { kind: 'custom', name: 'searchCommunitiesEligibility' },
        ],
      })
      await runAndCapture(scenario, async () => {
        const result = await searchCommunities(continuation ? { ...options, after } : options)
        const ids = result.results.map(row => row.id)
        if (continuation) assert.equal(new Set([...firstIds, ...ids]).size, 2 * LIMIT)
        else assert.deepEqual(ids, firstIds)
      })
    }
  }
}
