import assert from 'node:assert/strict'
import { registerScenarioContract } from '../plan-expectations.mts'
import { heavyFollowUser, runAndCapture, seedUser } from '../run-support.mts'
import { searchLinks, searchWeb } from '../run-services.mts'

const PAGE_LIMIT = 25

const CRAWL_PARTITIONS = {
  crawl_chunks: 'A common term matches chunks across every crawl in the recency window.',
  crawls: 'The recency window spans many crawl id ranges.',
}

/** `seed` appears in every seeded chunk, so the ranked chunk input is the whole seeded corpus. */
export async function runWebSearchScenarios(): Promise<void> {
  registerScenarioContract('web-search-common-term', {
    expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
    crossPartition: CRAWL_PARTITIONS,
  })
  await runAndCapture('web-search-common-term', async () => {
    const page = await searchWeb({ query: 'seed', limit: PAGE_LIMIT })
    assert.equal(page.results.length, PAGE_LIMIT)
  })

  // Signed-in viewers, so no result comes from the signed-out cache.
  const scenarios = [
    ['web-search-site-only', seedUser, 'web', 'site:seed-host-1.example.com'],
    ['web-search-community', seedUser, 'community', ''],
    ['web-search-community-text', seedUser, 'community', 'seed-host-7'],
    ['web-search-following', heavyFollowUser, 'following', ''],
  ] as const
  for (const [id, viewer, scope, query] of scenarios) {
    registerScenarioContract(id, {
      expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
      crossPartition: CRAWL_PARTITIONS,
    })
    await runAndCapture(id, async () => {
      const page = await searchLinks(viewer, scope, { query, limit: PAGE_LIMIT })
      assert.ok(page.results.length > 0)
    })
  }
}
