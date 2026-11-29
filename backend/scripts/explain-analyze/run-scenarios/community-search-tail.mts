import assert from 'node:assert/strict'
import { encodeCursor } from '@modules/pagination'
import { insertTestCommunityListItem } from '@voucha/test-helpers/entities/community-list-items'
import {
  hardDeleteTestCommunity,
  insertTestCommunity,
} from '@voucha/test-helpers/entities/communities'
import { hardDeleteTestTopic, insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { registerScenarioContract } from '../plan-expectations.mts'
import { searchCommunities } from '../run-services.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import { getCommunityMemberRankingTail } from '../seed-data/community-search-fixtures.mts'

export async function runCommunitySearchTailScenarios(limit: number): Promise<void> {
  const [last, beforeLast] = await getCommunityMemberRankingTail()
  assert.ok(last && beforeLast)
  const tailScenario = 'search-communities-members-last-page'
  registerScenarioContract(tailScenario, {
    expectations: [
      // Both modes read three rows from each relation.
      { kind: 'maxProcessedRows', relation: 'communities', max: 4 },
      { kind: 'maxProcessedRows', relation: 'mv_community_search_counts', max: 4 },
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

  const snapshotId = seedUuid(10_000, '14')
  const fresh = await insertTestCommunity({ createdById: seedUser.id })
  try {
    const topicId = await insertTestTopic({
      name: `Ranked search ${fresh.id}`,
      slug: `ranked-search-${fresh.id}`,
      createdById: seedUser.id,
    })
    try {
      for (const communityId of [snapshotId, fresh.id]) {
        await insertTestCommunityListItem({ communityId, itemType: 'topic', entityId: topicId })
      }
      const sparseScenario = 'search-communities-members-sparse-topic'
      registerScenarioContract(sparseScenario, {
        expectations: [
          // Both modes read seven community rows and two view rows.
          { kind: 'maxProcessedRows', relation: 'communities', max: 9 },
          { kind: 'maxProcessedRows', relation: 'mv_community_search_counts', max: 3 },
        ],
      })
      await runAndCapture(sparseScenario, async () => {
        const page = await searchCommunities({ sort: 'members', limit, topicIds: [topicId] })
        assert.deepEqual(
          page.results.map(row => row.id),
          [fresh.id, snapshotId],
        )
        assert.equal(page.page_info.has_next_page, false)
      })
    } finally {
      await hardDeleteTestTopic(topicId)
    }
  } finally {
    await hardDeleteTestCommunity(fresh.id)
  }
}
