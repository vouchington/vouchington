import assert from 'node:assert/strict'
import { registerScenarioContract } from '../plan-expectations.mts'
import { heavyFollowUser, runAndCapture, seedUser } from '../run-support.mts'
import { findCommunityLinks, listVouchedLinks, searchLinks, searchWeb } from '../run-services.mts'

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

  registerScenarioContract('my-vouched-links', {
    expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
    crossPartition: { crawls: 'Vouches include pages from any crawl partition.' },
  })
  await runAndCapture('my-vouched-links', async () => {
    await listVouchedLinks(seedUser.id, {
      query: 'seed site:example.com',
      sort: 'newest',
      limit: PAGE_LIMIT,
    })
  })

  // Signed-in viewers, so no result comes from the signed-out cache.
  for (const scope of ['community', 'following'] as const) {
    const id = `web-search-random-${scope}`
    registerScenarioContract(id, {
      expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
      crossPartition: CRAWL_PARTITIONS,
    })
    await runAndCapture(id, async () => {
      // Only the pick: the page it lands on may have no title, and the scenarios below read titles.
      const page = await findCommunityLinks(
        heavyFollowUser,
        scope,
        { query: '', limit: 1 },
        { previous: null },
      )
      assert.equal(page.rows.length, 1)
    })
  }
  const scenarios = [
    ['web-search-trusted', seedUser, 'web', 'seed', 'trusted'],
    ['web-search-most-vouched', seedUser, 'community', '', 'most_vouched'],
    ['web-search-following-most-vouched', heavyFollowUser, 'following', '', 'most_vouched'],
    ['web-search-site-only', seedUser, 'web', 'site:seed-host-1.example.com'],
    ['web-search-community', seedUser, 'community', ''],
    ['web-search-community-text', seedUser, 'community', 'seed-host-7'],
    ['web-search-following', heavyFollowUser, 'following', ''],
  ] as const
  for (const [id, viewer, scope, query, sort] of scenarios) {
    registerScenarioContract(id, {
      expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
      crossPartition: CRAWL_PARTITIONS,
    })
    await runAndCapture(id, async () => {
      const page = await searchLinks(viewer, scope, { sort, query, limit: PAGE_LIMIT })
      assert.ok(page.results.length > 0)
    })
  }
}
