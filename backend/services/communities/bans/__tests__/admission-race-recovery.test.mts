import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityApplication,
  insertTestCommunityInvite,
  insertTestCommunityMember,
  listTestCommunityBanReconciliationIds,
  listTestCommunityIdsVisibleWhere,
} from '@voucha/test-helpers'
import { runBeforeNextPostgresCommitForTest } from '@voucha/test-helpers/injected-transaction-queries'
import { describe, expect, it } from 'vitest'
import { approveApplication } from '../../applications/review.mts'
import { currentUserCanViewCommunity, communityViewerVisibilitySql } from '../../authorization.mts'
import { redeemInviteCode } from '../../invites/redeem.mts'
import { getCommunityMember } from '../../members/get.mts'
import { joinCommunity } from '../../members/join.mts'
import { banUserFromCommunity } from '../create.mts'
import { getActiveCommunityBan } from '../get.mts'
import { processCommunityBanReconciliation } from '../reconcile-membership.mts'

describe('admission that commits beside an uncommitted ban', () => {
  it.for(['join', 'invite redemption', 'application approval'] as const)(
    '%s is denied on reads and cleaned up by reconciliation',
    async (admission, { onTestFinished }) => {
      const [owner, member] = await Promise.all([createTestUser(), createTestUser()])
      const isPrivate = admission !== 'join'
      const community = await insertTestCommunity({
        createdById: owner.id,
        visibility: isPrivate ? 'private' : 'public',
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

      // The admission runs while the ban is written and uncommitted, so it cannot see the ban.
      const restore = runBeforeNextPostgresCommitForTest(async () => {
        restore()
        await admit()
        expect(
          await getCommunityMember(community.id, member.id, { readOnly: false }),
        ).not.toBeNull()
        // Only the admission's own event is committed; the ban's is still invisible.
        expect(await listTestCommunityBanReconciliationIds(community.id, member.id)).toHaveLength(1)
      })
      onTestFinished(restore)
      await banUserFromCommunity(owner, community.id, member.id)

      // The ban is committed: private reads deny the user even if the membership row remains.
      const ban = await getActiveCommunityBan(community.id, member.id, { readOnly: false })
      expect(ban).not.toBeNull()
      const membership = await getCommunityMember(community.id, member.id, { readOnly: false })
      const visibleToUser = !isPrivate
      expect(currentUserCanViewCommunity(member, community, membership, !!ban)).toBe(visibleToUser)
      expect(
        await listTestCommunityIdsVisibleWhere(
          community.id,
          communityViewerVisibilitySql(member, true),
        ),
      ).toHaveLength(visibleToUser ? 1 : 0)

      // Reconciliation removes whatever membership survived and drains this pair's events.
      for (const id of await listTestCommunityBanReconciliationIds(community.id, member.id))
        expect(await processCommunityBanReconciliation(id)).toBe(true)
      expect(await getCommunityMember(community.id, member.id, { readOnly: false })).toBeNull()
      expect(await listTestCommunityBanReconciliationIds(community.id, member.id)).toEqual([])
    },
  )
})
