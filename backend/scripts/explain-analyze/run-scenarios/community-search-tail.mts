import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { insertTestCommunityListItem } from '@voucha/test-helpers/entities/community-list-items'
import { insertTestCommunity } from '@voucha/test-helpers/entities/communities'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { registerScenarioContract } from '../plan-expectations.mts'
import { searchCommunities } from '../run-services.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { getCommunityMemberRankingTail } from '../seed-data/community-search-fixtures.mts'
import { withRolledBackCapture } from './rollback-capture.mts'

export async function runCommunitySearchTailScenarios(limit: number): Promise<void> {
  const [last, beforeLast] = await getCommunityMemberRankingTail()
  assert.ok(last && beforeLast)
  const tailScenario = 'search-communities-members-last-page'
  registerScenarioContract(tailScenario, {
    expectations: [
      // Both modes include one extra community visibility lookup for the cursor anchor.
      { kind: 'maxProcessedRows', relation: 'communities', max: 4 },
      { kind: 'maxProcessedRows', relation: 'mv_community_search_counts', max: 3 },
    ],
  })
  await runAndCapture(tailScenario, async () => {
    const page = await searchCommunities({
      sort: 'members',
      limit,
      after: encodeCursor(beforeLast),
    })
    assert.deepEqual(
      page.results.map(row => row.id),
      [last.id],
    )
    assert.equal(page.page_info.has_next_page, false)
  })

  await using transaction = await beginTransaction()
  const snapshotId = seedUuid(10_000, '14')
  const fresh = await insertTestCommunity({
    name: 'Noise Community 0 Extension',
    query: transaction,
    createdById: seedUser.id,
  })
  await withRolledBackCapture(transaction, async () => {
    const topicId = await insertTestTopic(
      {
        name: `Ranked search ${fresh.id}`,
        slug: `ranked-search-${fresh.id}`,
        createdById: seedUser.id,
      },
      { query: transaction },
    )
    for (const communityId of [snapshotId, fresh.id]) {
      await insertTestCommunityListItem({
        communityId,
        itemType: 'topic',
        entityId: topicId,
        query: transaction,
      })
    }
    const sparseScenario = 'search-communities-members-sparse-topic'
    registerScenarioContract(sparseScenario, {
      expectations: [
        // Both modes read seven community rows and two view rows.
        { kind: 'maxProcessedRows', relation: 'communities', max: 7 },
        { kind: 'maxProcessedRows', relation: 'mv_community_search_counts', max: 2 },
      ],
    })
    await runAndCapture(
      sparseScenario,
      async () => {
        const page = await searchCommunities({
          sort: 'members',
          limit,
          topicIds: [topicId],
          query: transaction,
        })
        assert.deepEqual(
          page.results.map(row => row.id),
          [fresh.id, snapshotId],
        )
        assert.equal(page.page_info.has_next_page, false)
      },
      undefined,
      undefined,
      { transaction },
    )
  })

  const textScenario = 'search-communities-members-sparse-text'
  registerScenarioContract(textScenario, {
    expectations: [
      // Two matches underfill the page. Both modes exhaust the ranking walk and probe its newest key.
      { kind: 'maxProcessedRows', relation: 'communities', max: 47_297 },
      { kind: 'maxProcessedRows', relation: 'mv_community_search_counts', max: 23_647 },
    ],
  })
  await runAndCapture(
    textScenario,
    async () => {
      const page = await searchCommunities({
        sort: 'members',
        limit,
        search: 'Noise Community 0',
        query: transaction,
      })
      assert.deepEqual(
        page.results.map(row => row.id),
        [fresh.id, snapshotId],
      )
      assert.equal(page.page_info.has_next_page, false)
    },
    undefined,
    undefined,
    { transaction },
  )
}
