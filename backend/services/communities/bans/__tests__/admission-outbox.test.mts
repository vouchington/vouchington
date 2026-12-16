import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityApplication,
  insertTestCommunityBan,
  insertTestCommunityInvite,
  insertTestCommunityMember,
  listTestCommunityBanReconciliationIds,
} from '@voucha/test-helpers'
import { interceptPostgresTransactionQueriesForTest } from '@voucha/test-helpers/injected-transaction-queries'
import { approveApplication } from '../../applications/review.mts'
import { redeemInviteCode } from '../../invites/redeem.mts'
import { getCommunityMember } from '../../members/get.mts'
import { joinCommunity } from '../../members/join.mts'
import { processCommunityBanReconciliation } from '../reconcile-membership.mts'

describe('admission outbox transaction boundary', () => {
  it.each(['join', 'invite redemption', 'application approval'] as const)(
    '%s commits membership and reconciliation together',
    async admission => {
      const [owner, member] = await Promise.all([createTestUser(), createTestUser()])
      const community = await insertTestCommunity({
        createdById: owner.id,
        visibility: admission === 'join' ? 'public' : 'private',
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner.id,
        role: 'owner',
      })
      const target = { communityId: community.id, userId: member.id }
      const invite =
        admission === 'invite redemption'
          ? await insertTestCommunityInvite({
              communityId: community.id,
              invitedById: owner.id,
              invitedUserId: member.id,
            })
          : null
      const application =
        admission === 'application approval' ? await insertTestCommunityApplication(target) : null
      const admit = () =>
        invite
          ? redeemInviteCode(member.id, invite.code)
          : application
            ? approveApplication(owner, application.id)
            : joinCommunity(member.id, community)

      await using observer = await beginTransaction()
      const observerOptions = { query: observer }
      const readMembership = () => getCommunityMember(community.id, member.id, observerOptions)
      const readEvents = () =>
        listTestCommunityBanReconciliationIds(community.id, member.id, observerOptions)
      const failure = new Error('admission rolled back before commit')
      const restore = interceptPostgresTransactionQueriesForTest(
        (statement, values) =>
          statement.includes('/* deletePendingInvitesForMember */') &&
          values.includes(community.id) &&
          values.includes(member.id),
        async () => {
          // The member write has finished on the writer. Neither row can be read on the observer.
          expect(await readMembership()).toBeNull()
          expect(await readEvents()).toEqual([])
          throw failure
        },
      )
      await expect(admit().finally(restore)).rejects.toThrow(failure)
      expect(await readMembership()).toBeNull()
      expect(await readEvents()).toEqual([])

      await admit()
      expect(await readMembership()).not.toBeNull()
      const events = await readEvents()
      expect(events).toHaveLength(1)
      await observer.commit()

      await insertTestCommunityBan({ ...target, bannedById: owner.id })
      expect(await processCommunityBanReconciliation(events[0]!)).toBe(true)
      expect(await getCommunityMember(community.id, member.id, { readOnly: false })).toBeNull()
    },
  )
})
