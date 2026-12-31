import { getUserShares } from '@services/follower-distributions/user-shares'
import assert from 'node:assert/strict'
import { beginTransaction, read } from '@data-stores/psql'
import { assertCanDistribute } from '@services/follower-distributions/create-guards'
import { recoverCommunityModerationRunForPost } from '@services/communities/publications/moderation-run-recovery'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedPostId, seedUser } from '../run-support.mts'
import { deleteRetentionCandidates } from '@services/data-retention/cleanup-federation-delete'
import { postSeedTimestampMs, seedUuidAtTimestamp, seedUuid } from '../seed-data/common.mts'

export async function runFollowerDistributionScenarios(): Promise<void> {
  const { rows } = await read<{ id: string }>(
    `/* explainAnalyzeRun */ SELECT id FROM rss_feed_items ORDER BY id LIMIT 1`,
  )
  const itemId = rows[0]?.id
  assert.ok(itemId, 'Follower distribution scenarios require seeded RSS items')
  const actions = ['post_share', 'post_send', 'rss_feed_item_share', 'rss_feed_item_send'] as const
  for (const action of actions) {
    const id = `follower-distribution-rate-limit-${action}`
    registerScenarioContract(id, {
      expectations: [
        { kind: 'queryBinds', token: 'sender_user_id' },
        { kind: 'queryBinds', token: 'follower_distribution_deliveries' },
        { kind: 'maxProcessedRows', relation: 'follower_distributions', max: 4 },
        { kind: 'maxProcessedRows', relation: 'follower_distribution_deliveries', max: 4 },
      ],
    })
    await runAndCapture(id, async () => {
      await using query = await beginTransaction()
      await assert.rejects(
        assertCanDistribute(
          seedUser.id,
          action,
          action.startsWith('post_') ? seedPostId : itemId,
          null,
          query,
        ),
        { statusCode: 429 },
      )
    })
  }
  registerScenarioContract('profile-shares-newest', {
    expectations: [
      { kind: 'queryBinds', token: 'sender_user_id' },
      { kind: 'maxProcessedRows', relation: 'follower_distributions', max: 30 },
    ],
  })
  await runAndCapture('profile-shares-newest', async () => {
    const page = await getUserShares(seedUser, seedUuid(10_000, '01'), { limit: 25 })
    assert.equal(page.results.length, 25)
    assert.equal(page.page_info.has_next_page, true)
  })
  await runSelectedRecipientsScenario()
  await runRetentionScenario('deliveries', 600_000)
  await runRetentionScenario('selected', 600_001)
  await runCommunityModerationRecoveryScenario()
}

async function runCommunityModerationRecoveryScenario(): Promise<void> {
  registerScenarioContract('community-moderation-run-recovery', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'posts', max: 1 },
      { kind: 'maxProcessedRows', relation: 'community_post_reviews', max: 1 },
    ],
  })
  await runAndCapture('community-moderation-run-recovery', async () => {
    assert.equal(
      await recoverCommunityModerationRunForPost(seedPostId),
      false,
      'A creation bypass must leave the seeded post unrequested',
    )
  })
}

// The recent-distribution check and the selected-follower check share one statement that runs
// after the advisory lock. User 3 is followed by users 1 and 2 (ring plus heavy-follow seed), and
// an absent post id keeps the recent check from rejecting.
async function runSelectedRecipientsScenario(): Promise<void> {
  const senderId = seedUuid(3, '01')
  const followerIds = [seedUuid(1, '01'), seedUuid(2, '01')].toSorted()
  registerScenarioContract('follower-distribution-selected-recipients', {
    expectations: [
      { kind: 'queryBinds', token: 'sender_user_id' },
      { kind: 'queryBinds', token: 'relation__user__follow__user' },
      { kind: 'maxProcessedRows', relation: 'follower_distributions', max: 4 },
      { kind: 'maxProcessedRows', relation: 'relation__user__follow__user', max: 4 },
    ],
  })
  await runAndCapture('follower-distribution-selected-recipients', async () => {
    await using query = await beginTransaction()
    const found = await assertCanDistribute(
      senderId,
      'post_send',
      seedUuid(0, '7f'),
      followerIds,
      query,
    )
    assert.deepEqual(found, followerIds, 'Both seeded followers must be returned')
  })
}

async function runRetentionScenario(kind: 'deliveries' | 'selected', index: number): Promise<void> {
  const label = `follower-retention-${kind}`
  const id = seedUuidAtTimestamp(postSeedTimestampMs(0), index)
  const cutoff = new Date(postSeedTimestampMs(0) + 1)
  registerScenarioContract(label, {
    allowEmptyResult: true, // DELETE without RETURNING reports zero rows at the plan root.
    expectations: [
      { kind: 'maxProcessedRows', relation: 'follower_distributions', max: 2 },
      { kind: 'maxProcessedRows', relation: 'follower_distribution_deliveries', max: 64 },
      { kind: 'maxProcessedRows', relation: 'follower_distribution_selected_recipients', max: 64 },
    ],
  })
  await runAndCapture(
    label,
    async () => {
      await using query = await beginTransaction()
      assert.deepEqual(await deleteRetentionCandidates(query, cutoff, [{ id }], 32), {
        deleted: 0,
        childrenDeleted: 32,
      })
    },
    undefined,
    undefined,
    {
      exactCapturedNames: [
        'deleteExpiredFollowerDeliveries',
        ...(kind === 'selected' ? ['deleteExpiredFollowerSelectedRecipients'] : []),
        'deleteExpiredFollowerDistributions',
      ],
    },
  )
}
