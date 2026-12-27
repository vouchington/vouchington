import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { listStaffTopicClaims } from '@services/topic-claims/get'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  createClaimFixtureUsers,
  createTopicClaimFixtureTopic,
  insertTopicClaimFixtures,
} from '../seed-data/topic-claim-capacity.mts'

const PAGE_SIZE = 100
const TARGET_CLAIM_COUNT = PAGE_SIZE + 1

export async function runStaffTopicClaimScenarios(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    const topicId = await createTopicClaimFixtureTopic(transaction)
    const users = await createClaimFixtureUsers(transaction, TARGET_CLAIM_COUNT * 2)
    const fixture = await insertTopicClaimFixtures(
      transaction,
      users.map(() => topicId),
      users,
      80,
    )
    await transaction(
      `/* seedPendingStaffTopicClaims */
      INSERT INTO topic_claims (topic_id, claimant_user_id, submitted_at)
      SELECT $1, id, CURRENT_TIMESTAMP FROM unnest($2::uuid[]) AS users(id)`,
      [topicId, await createClaimFixtureUsers(transaction, TARGET_CLAIM_COUNT * 2)],
    )
    await transaction('/* analyzeTopicClaimCapacity */ ANALYZE topic_claims')
    for (const verified of [false, true]) {
      const name = verified ? 'topic-claims-staff-verified' : 'topic-claims-staff-pending'
      registerScenarioContract(name, {
        expectations: [
          { kind: 'maxProcessedRows', relation: 'topic_claims', max: TARGET_CLAIM_COUNT },
        ],
        seededRows: {
          topic_claims: fixture.allIds.length + TARGET_CLAIM_COUNT * 2,
        },
      })
      await runAndCapture(
        name,
        async () => {
          const options = { verified, limit: PAGE_SIZE, query: transaction }
          const first = await listStaffTopicClaims(options)
          assert.ok(first.page_info.end_cursor)
          const next = await listStaffTopicClaims({ ...options, after: first.page_info.end_cursor })
          assert.equal(next.claims.length, PAGE_SIZE)
          assert.ok(next.claims[0]!.id < first.claims.at(-1)!.id)
        },
        undefined,
        'listStaffTopicClaims',
        {
          exactCapturedNames: ['listStaffTopicClaims', 'listStaffTopicClaims'],
          transaction,
        },
      )
    }
  } finally {
    await write('/* restoreStaffTopicClaimStats */ ANALYZE topic_claims')
  }
}
