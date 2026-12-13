import assert from 'node:assert/strict'
import { beginTransaction, read } from '@data-stores/psql'
import { getCapturedQueries } from '@voucha/test-helpers/explain-analyze'
import { assertCanDistribute } from '@services/follower-distributions/create-guards'
import { hasPostCreationModerationBypass } from '@services/posts/create/moderation-bypass'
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
  await runSelectedRecipientsScenario()
  await runRetentionScenario('deliveries', 600_000)
  await runRetentionScenario('selected', 600_001)
  registerScenarioContract('post-creation-moderation-bypass', {
    expectations: [
      { kind: 'custom', name: 'postCreationBypassPointRead' },
      { kind: 'maxProcessedRows', relation: 'posts', max: 1 },
    ],
  })
  await runAndCapture('post-creation-moderation-bypass', async () => {
    assert.equal(
      await hasPostCreationModerationBypass(seedPostId),
      true,
      'The post point read must return its seeded bypass decision',
    )
  })
  const captured = getCapturedQueries().find(query =>
    query.text.includes('hasPostCreationModerationBypass'),
  )
  const bound = captured?.text.match(/\bWHERE\s+id\s*=\s*\$(\d+)/iu)
  assert.ok(captured && bound, 'Moderation bypass must bind the post id')
  assert.equal(captured.values[Number(bound[1]) - 1], seedPostId)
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
