import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestUserDirect,
  insertFederationRetentionFixturesForTest,
  insertTestPost,
} from '@voucha/test-helpers'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { dataRetentionConfig } from '../config.mts'
import { deleteTestUser } from '@voucha/test-helpers/data-stores/psql/moderation-admission-relations'
import { deleteTestPost } from '@voucha/test-helpers/entities/posts'
import {
  cleanupActivityPubReplayLedgerForTest,
  cleanupFollowerRetentionForTest,
} from '@voucha/test-helpers/federation-retention-scopes'
import {
  removeNextFollowerRetentionCandidateForTest,
  removeNextInboxReplayCandidateForTest,
} from '@voucha/test-helpers/federation-retention'

describe('federation retention continuation', () => {
  it('applies the current profile window to existing completed shares', async () => {
    const sender = await createTestUserDirect()
    const recipient = await createTestUserDirect()
    const postId = await insertTestPost({
      title: 'Profile retention fixture',
      slug: `profile-retention-${sender.id}`,
      createdById: sender.id,
      markdown: '',
    })
    onTestFinished(async () => {
      await deleteTestPost(postId)
      await deleteTestUser(recipient.id)
      await deleteTestUser(sender.id)
    })
    await withPostgresTransactionForTest(async query => {
      const now = new Date()
      const ids = await insertFederationRetentionFixturesForTest({
        senderUserId: sender.id,
        recipientUserId: recipient.id,
        postId,
        now,
        query,
      })
      const scope = { followerDistributionIds: [ids.currentFollowerDistributionId] }
      const sweep = (days: number) =>
        cleanupFollowerRetentionForTest(
          { batchSize: 1, maxBatches: 1, now: new Date(now.getTime() + days * 86_400_000), scope },
          query,
        )
      expect((await sweep(364)).deleted).toBe(0)
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, { profile_share_retention_days: 730 })
      expect((await sweep(366)).deleted).toBe(0)
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, { profile_share_retention_days: 7 })
      expect((await sweep(8)).deleted).toBe(1)
    })
  })

  it('finds no unscoped terminal follower candidates before the UUIDv7 epoch', async () => {
    await withPostgresTransactionForTest(async query => {
      const beforeEpoch = new Date(0)
      expect(
        await cleanupFollowerRetentionForTest(
          { batchSize: 1, maxBatches: 1, now: beforeEpoch, scope: { followerDistributionIds: [] } },
          query,
        ),
      ).toEqual({ deleted: 0, hasMore: false, continuationPosition: null })
    })
  })

  it('finishes an owned follower page when its next candidate disappears', async () => {
    const sender = await createTestUserDirect()
    const recipient = await createTestUserDirect()
    const postId = await insertTestPost({
      title: 'Follower retention continuation fixture',
      slug: `follower-retention-continuation-${sender.id}`,
      createdById: sender.id,
      markdown: '',
    })
    onTestFinished(async () => {
      await deleteTestPost(postId)
      await deleteTestUser(recipient.id)
      await deleteTestUser(sender.id)
    })

    await withPostgresTransactionForTest(async query => {
      const now = new Date()
      const ids = await insertFederationRetentionFixturesForTest({
        senderUserId: sender.id,
        recipientUserId: recipient.id,
        postId,
        now,
        query,
      })
      const scope = { followerDistributionIds: ids.expiredFollowerDistributionIds }

      const first = await cleanupFollowerRetentionForTest(
        { batchSize: 1, maxBatches: 1, now, scope },
        query,
      )
      expect(first).toEqual({
        deleted: 1,
        hasMore: true,
        continuationPosition: { id: ids.expiredFollowerDistributionIds[0] },
      })
      await removeNextFollowerRetentionCandidateForTest(
        query,
        ids.expiredFollowerDistributionIds[1]!,
      )
      const second = await cleanupFollowerRetentionForTest(
        { batchSize: 1, maxBatches: 1, now, scope },
        query,
      )
      expect(second).toEqual({ deleted: 0, hasMore: false, continuationPosition: null })
    })
  })

  it('finishes an owned inbox replay page when its next identity disappears', async () => {
    const sender = await createTestUserDirect()
    const recipient = await createTestUserDirect()
    const postId = await insertTestPost({
      title: 'Inbox replay continuation fixture',
      slug: `inbox-replay-continuation-${sender.id}`,
      createdById: sender.id,
      markdown: '',
    })
    onTestFinished(async () => {
      await deleteTestPost(postId)
      await deleteTestUser(recipient.id)
      await deleteTestUser(sender.id)
    })

    await withPostgresTransactionForTest(async query => {
      const now = new Date()
      const ids = await insertFederationRetentionFixturesForTest({
        senderUserId: sender.id,
        recipientUserId: recipient.id,
        postId,
        now,
        query,
      })
      const scope = { activityIds: ids.expiredInboxActivityIds }

      const first = await cleanupActivityPubReplayLedgerForTest({
        batchSize: 1,
        maxBatches: 1,
        now,
        borrowedQuery: query,
        scope,
      })
      expect(first).toMatchObject({ deleted: 1, hasMore: true })
      await removeNextInboxReplayCandidateForTest(query, ids.expiredInboxActivityIds[1]!)
      const second = await cleanupActivityPubReplayLedgerForTest({
        batchSize: 1,
        maxBatches: 1,
        now,
        borrowedQuery: query,
        scope,
      })
      expect(second).toEqual({ deleted: 0, hasMore: false, continuationPosition: null })
    })
  })
})
