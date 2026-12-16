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
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { getTestPurgeCommunity } from '@voucha/test-helpers/user-purge-communities'
import { getCommunityMember } from '../../communities/members/get.mts'
import { cleanupSoftDeletedUser } from '../cleanup-soft-deleted-user.mts'

describe('retention successor eligibility', () => {
  it('archives with only the transaction using the regular writer for successor scans', async () => {
    const owner = await createTestUserDirect()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const window = createTestRetentionWindow()
    await softDeleteUserAt(owner.id, window.firstEligibleDate)
    const { queries } = await observeTestPostgresClientQueries(() =>
      cleanupSoftDeletedUser(owner.id, window.upperBoundDate),
    )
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
      await cleanupSoftDeletedUser(
        owner.id,
        window.upperBoundDate,
        undefined,
        10,
        { remainingRows: 10 },
        result.userPurge,
      )
      const updated = await getTestPurgeCommunity(community.id)
      expect(updated?.archived_at instanceof Date).toBe(action === 'suspend')
      expect(await getCommunityMember(community.id, moderator.id)).toMatchObject({
        role: action === 'suspend' ? 'moderator' : 'owner',
      })
    },
  )
})
