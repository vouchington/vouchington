import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { encodeScopedUuidCursor } from '@modules/pagination'
import { listTopicClaimsForTopic, listTopicClaimsForUser } from '@services/topic-claims/get'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'
import {
  createClaimFixtureUsers,
  createTopicClaimFixtureTopic,
  HISTORY_PER_LIVE_CLAIM,
  insertTopicClaimFixtures,
} from '../seed-data/topic-claim-capacity.mts'

const PAGE_SIZE = 100
const TARGET_CLAIM_COUNT = PAGE_SIZE + 1
const TOPIC_REJECTED_PER_LIVE_CLAIM = 80
export async function runTopicClaimCapacityScenarios(): Promise<void> {
  const topicIds = Array.from({ length: TARGET_CLAIM_COUNT }, (_, index) => seedUuid(index, '04'))
  const backgroundTopics = Array.from({ length: 20 }, () => topicIds).flat()
  try {
    await using transaction = await beginTransaction()
    const topicId = await createTopicClaimFixtureTopic(transaction)
    const claimantIds = await createClaimFixtureUsers(transaction, TARGET_CLAIM_COUNT)
    const backgroundClaimantIds = await createClaimFixtureUsers(transaction, 20)
    const background = await insertTopicClaimFixtures(
      transaction,
      backgroundTopics,
      backgroundClaimantIds.flatMap(id => topicIds.map(() => id)),
    )
    const fixture = await insertTopicClaimFixtures(
      transaction,
      claimantIds.map(() => topicId),
      claimantIds,
      TOPIC_REJECTED_PER_LIVE_CLAIM,
    )
    assert.equal(fixture.liveIds.length, TARGET_CLAIM_COUNT)
    assert.equal(fixture.allIds.length, TARGET_CLAIM_COUNT * (TOPIC_REJECTED_PER_LIVE_CLAIM + 1))
    await transaction('/* analyzeTopicClaimCapacity */ ANALYZE topic_claims')
    registerScenarioContract('topic-claims-for-topic-at-live-cap', {
      expectations: [
        { kind: 'maxProcessedRows', relation: 'topic_claims', max: TARGET_CLAIM_COUNT },
      ],
      seededRows: { topic_claims: fixture.allIds.length + background.allIds.length },
    })
    const scope = `topic-claims:topic:${topicId}:staff:true:id-desc`
    await runAndCapture(
      'topic-claims-for-topic-at-live-cap',
      async () => {
        const first = await listTopicClaimsForTopic(topicId, {
          activeOnly: true,
          limit: PAGE_SIZE,
          query: transaction,
        })
        const ids = fixture.liveIds.toSorted().toReversed()
        assertClaimPage(first, ids.slice(0, PAGE_SIZE), scope, true)
        const last = await listTopicClaimsForTopic(topicId, {
          activeOnly: true,
          limit: PAGE_SIZE,
          query: transaction,
          after: first.page_info.end_cursor!,
        })
        assertClaimPage(last, ids.slice(PAGE_SIZE), scope, false)
      },
      undefined,
      'listTopicClaimsForTopic',
      { exactCapturedNames: ['listTopicClaimsForTopic', 'listTopicClaimsForTopic'], transaction },
    )
  } finally {
    await write('/* restoreTopicClaimCapacityStats */ ANALYZE topic_claims')
  }

  try {
    await using transaction = await beginTransaction()
    const [claimantId, ...userBackgroundClaimantIds] = await createClaimFixtureUsers(
      transaction,
      21,
    )
    assert.ok(claimantId)
    const background = await insertTopicClaimFixtures(
      transaction,
      backgroundTopics,
      userBackgroundClaimantIds.flatMap(id => topicIds.map(() => id)),
    )
    const userFixture = await insertTopicClaimFixtures(
      transaction,
      topicIds,
      topicIds.map(() => claimantId),
    )
    assert.equal(userFixture.liveIds.length, TARGET_CLAIM_COUNT)
    assert.equal(userFixture.allIds.length, TARGET_CLAIM_COUNT * (HISTORY_PER_LIVE_CLAIM + 1))
    await transaction('/* analyzeTopicClaimCapacity */ ANALYZE topic_claims')
    registerScenarioContract('topic-claims-for-user-at-live-cap', {
      expectations: [
        { kind: 'maxProcessedRows', relation: 'topic_claims', max: TARGET_CLAIM_COUNT },
      ],
      seededRows: { topic_claims: userFixture.allIds.length + background.allIds.length },
    })
    const scope = `topic-claims:user:${claimantId}:all:true:id-desc`
    await runAndCapture(
      'topic-claims-for-user-at-live-cap',
      async () => {
        const first = await listTopicClaimsForUser(claimantId, {
          verifiedOnly: true,
          limit: PAGE_SIZE,
          query: transaction,
        })
        const ids = userFixture.liveIds.toSorted().toReversed()
        assertClaimPage(first, ids.slice(0, PAGE_SIZE), scope, true)
        const last = await listTopicClaimsForUser(claimantId, {
          verifiedOnly: true,
          limit: PAGE_SIZE,
          query: transaction,
          after: first.page_info.end_cursor!,
        })
        assertClaimPage(last, ids.slice(PAGE_SIZE), scope, false)
      },
      undefined,
      'listTopicClaimsForUser',
      { exactCapturedNames: ['listTopicClaimsForUser', 'listTopicClaimsForUser'], transaction },
    )
  } finally {
    await write('/* restoreTopicClaimCapacityStats */ ANALYZE topic_claims')
  }
}

function assertClaimPage(
  page: Awaited<ReturnType<typeof listTopicClaimsForUser>>,
  ids: readonly string[],
  scope: string,
  hasNextPage: boolean,
): void {
  assert.deepEqual(
    page.results.map(claim => claim.id),
    ids,
  )
  assert.equal(page.page_info.has_next_page, hasNextPage)
  assert.equal(
    page.page_info.end_cursor,
    hasNextPage ? encodeScopedUuidCursor(ids.at(-1)!, scope) : null,
  )
}
