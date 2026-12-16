import { observeTestPostgresClientQueries } from '@voucha/test-helpers/postgres-query-pool-observer'
import { describe, expect, it } from 'vitest'
import {
  createTestRetentionWindow,
  createTestUserDirect,
  insertTestCommunity,
  insertTestCommunityMember,
  softDeleteUserAt,
  suspendTestUser,
  unsuspendTestUser,
} from '@voucha/test-helpers'
import {
  afterPostgresTransactionQueryForTest,
  interceptPostgresTransactionsForTest,
} from '@voucha/test-helpers/injected-postgres-transactions'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import { getTestPurgeCommunity } from '@voucha/test-helpers/user-purge-communities'
import { getCommunityMember } from '../../communities/members/get.mts'
import { cleanupSoftDeletedUser } from '../cleanup-soft-deleted-user.mts'
import { cleanupSoftDeletedUsers } from '../cleanup-soft-deleted-users.mts'
import { runUserPurgePage } from '../test-helpers/run-user-purge-page.mts'

describe('retention successor eligibility', () => {
  it.each([false, true])('defers an aborted archive page (resumed page: %s)', async resumed => {
    const owner = await createTestUserDirect()
    const community = await insertTestCommunity({ createdById: owner.id })
    const membership = await insertTestCommunityMember({
      communityId: community.id,
      userId: owner.id,
      role: 'owner',
    })
    const window = createTestRetentionWindow()
    await softDeleteUserAt(owner.id, window.firstEligibleDate)
    const userPurge = resumed
      ? { userId: owner.id, communityId: community.id, afterModeratorId: membership.id }
      : undefined
    const options = {
      now: window.now,
      retentionDays: window.retentionDays,
      userIds: [owner.id],
      batchSize: 2,
      maxBatches: 2,
      ...(userPurge ? { userPurge } : {}),
    }
    const restore = interceptPostgresTransactionsForTest(
      query =>
        rejectQuery(
          query,
          statement => statement.includes('cleanupUserOwnedCommunities:removeArchivedOwners'),
          Object.assign(new Error('serialization failure'), { code: '40001' }),
        ),
      true,
    )
    const deferred = await cleanupSoftDeletedUsers(options).finally(restore)
    expect(deferred).toEqual({
      deleted: 0,
      hasMore: true,
      ...(userPurge ? { userPurge } : {}),
    })
    await expect(getTestPurgeCommunity(community.id)).resolves.toMatchObject({ archived_at: null })
    await runUserPurgePage(() =>
      cleanupSoftDeletedUser(owner.id, window.upperBoundDate, undefined, 2, undefined, userPurge),
    )
    await expect(getTestPurgeCommunity(community.id)).resolves.toMatchObject({
      archived_at: expect.any(Date),
    })
  })

  it('defers ownership discovered after the isolation choice to the next page', async () => {
    const owner = await createTestUserDirect()
    const community = await insertTestCommunity({ createdById: owner.id })
    const window = createTestRetentionWindow()
    await softDeleteUserAt(owner.id, window.firstEligibleDate)
    const restore = afterPostgresTransactionQueryForTest(
      'cleanupSoftDeletedUserBatch: check target',
      values => values.includes(owner.id),
      async () => {
        await insertTestCommunityMember({
          communityId: community.id,
          userId: owner.id,
          role: 'owner',
        })
      },
    )
    const first = await cleanupSoftDeletedUser(owner.id, window.upperBoundDate).finally(restore)
    expect(first).toEqual({ deleted: 0, hasMore: true })
    expect(await getTestPurgeCommunity(community.id)).toMatchObject({ archived_at: null })
    expect(await getCommunityMember(community.id, owner.id)).toMatchObject({ role: 'owner' })
    await runUserPurgePage(() => cleanupSoftDeletedUser(owner.id, window.upperBoundDate))
    expect(await getTestPurgeCommunity(community.id)).toMatchObject({
      archived_at: expect.any(Date),
    })
  })

  it('archives with only the transaction using the regular writer for successor scans', async () => {
    const owner = await createTestUserDirect()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const window = createTestRetentionWindow()
    await softDeleteUserAt(owner.id, window.firstEligibleDate)
    const { queries } = await runUserPurgePage(async () => {
      const observed = await observeTestPostgresClientQueries(() =>
        cleanupSoftDeletedUser(owner.id, window.upperBoundDate),
      )
      return { ...observed.result, queries: observed.queries }
    })
    const scans = queries.filter(query =>
      query.text.includes('cleanupUserOwnedCommunities:successors'),
    )
    expect(scans.map(query => query.pool)).toEqual(['write'])
    expect(await getTestPurgeCommunity(community.id)).toMatchObject({
      archived_at: expect.any(Date),
    })
  })

  it.each(['suspend', 'reinstate'] as const)(
    'defers a stale ownership decision when administrators %s the moderator',
    async action => {
      const owner = await createTestUserDirect()
      const moderator = await createTestUserDirect()
      const community = await insertTestCommunity({ createdById: owner.id })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner.id,
        role: 'owner',
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: moderator.id,
        role: 'moderator',
      })
      const window = createTestRetentionWindow()
      await softDeleteUserAt(owner.id, window.firstEligibleDate)
      if (action === 'reinstate') await suspendTestUser(moderator.id)
      const restore = afterPostgresTransactionQueryForTest(
        'cleanupSoftDeletedUserBatch: check target',
        values => values.includes(owner.id),
        async () => {
          if (action === 'reinstate') await unsuspendTestUser(moderator.id)
          else await suspendTestUser(moderator.id)
        },
      )
      const result = await cleanupSoftDeletedUser(owner.id, window.upperBoundDate).finally(restore)
      expect(result.hasMore).toBe(true)
      expect(await getTestPurgeCommunity(community.id)).toMatchObject({ archived_at: null })
      expect(await getCommunityMember(community.id, owner.id)).toMatchObject({ role: 'owner' })
      await runUserPurgePage(() =>
        cleanupSoftDeletedUser(
          owner.id,
          window.upperBoundDate,
          undefined,
          10,
          undefined,
          result.userPurge,
        ),
      )
      const updated = await getTestPurgeCommunity(community.id)
      expect(updated?.archived_at instanceof Date).toBe(action === 'suspend')
      expect(await getCommunityMember(community.id, moderator.id)).toMatchObject({
        role: action === 'suspend' ? 'moderator' : 'owner',
      })
    },
  )
})
