import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  createTestPost,
  followUser,
  getPostShareRecipientIdsForTest,
} from '@voucha/test-helpers'
import { cleanupFollowerRetentionForTest } from '@voucha/test-helpers/federation-retention-scopes'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { sharePostWithFollowers } from '../create.mts'
import { processFollowerDistributionChunk } from '../process.mts'
import { deleteShare } from '../delete.mts'

describe('profile share retention', () => {
  it('retains a plain share after a week and purges the withdrawn delivery with its ledger', async () => {
    const [author, sender, follower] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await followUser(follower, sender)
    const post = await createTestPost({ user: author, privacy: 'public' })
    const { distribution_id } = await sharePostWithFollowers(sender, post.id)
    await processFollowerDistributionChunk(distribution_id)
    const target = { postId: post.id, sharedByUserId: sender.id }
    const sweep = () =>
      withCommittedPostgresTransactionForTest(query =>
        cleanupFollowerRetentionForTest(
          {
            batchSize: 1,
            maxBatches: 1,
            now: new Date(Date.now() + 8 * 86_400_000),
            scope: { followerDistributionIds: [distribution_id] },
          },
          query,
        ),
      )
    expect((await sweep()).deleted).toBe(0)
    expect(await getPostShareRecipientIdsForTest(target)).toEqual([follower.id])
    await deleteShare(sender.id, distribution_id)
    expect((await sweep()).deleted).toBe(1)
    expect(await getPostShareRecipientIdsForTest(target)).toEqual([])
  })
})
