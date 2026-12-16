import { beginTransaction, read, write } from '@data-stores/psql'
import { openOrGetOpenCase } from '@services/moderation-cases'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityApplication,
  insertTestCommunityInvite,
  insertTestCommunityMember,
  listTestCommunityBanReconciliationIds,
} from '@voucha/test-helpers'
import sql from 'sql-template-strings'
import { describe, expect, it } from 'vitest'
import { approveApplication } from '../../applications/review.mts'
import { currentUserCanViewCommunity, communityViewerVisibilitySql } from '../../authorization.mts'
import { redeemInviteCode } from '../../invites/redeem.mts'
import { getActiveCommunityMembersForUsers } from '../../members/batch.mts'
import { getCommunityMember } from '../../members/get.mts'
import { joinCommunity } from '../../members/join.mts'
import { writeCommunityMembershipMutation } from '../../members/write-membership.mts'
import { banUserFromCommunity } from '../create.mts'
import { getActiveCommunityBan } from '../get.mts'
import {
  processCommunityBanReconciliation,
  recordCommunityBanReconciliation,
} from '../reconcile-membership.mts'

describe('admission that commits beside an uncommitted ban', () => {
  it.each(['join', 'invite redemption', 'application approval'] as const)(
    '%s is denied on reads and cleaned up by reconciliation',
    async admission => {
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

      // Client A: the ban transaction, mirroring banUserFromCommunity, stays open.
      let committed: boolean
      {
        await using banner = await beginTransaction({ serializable: true })
        const options = { query: banner }
        const caseId = await openOrGetOpenCase({ entityType: 'user', entityId: member.id }, options)
        // The first read fixes the SERIALIZABLE snapshot before the admission commits.
        const before = await getActiveCommunityMembersForUsers(
          community.id,
          [owner.id, member.id],
          options,
        )
        expect(before.get(member.id) ?? null).toBeNull()
        await write(
          sql`/* admissionRaceRecovery:insertBan */
          INSERT INTO community_bans (community_id, user_id, banned_by_id, case_id)
          VALUES (${community.id}, ${member.id}, ${owner.id}, ${caseId})`,
          options,
        )
        await recordCommunityBanReconciliation(community.id, member.id, options)
        await writeCommunityMembershipMutation(
          sql`/* admissionRaceRecovery:kick */
          UPDATE community_members
          SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ${owner.id}
          WHERE community_id = ${community.id} AND user_id = ${member.id}
            AND removed_at IS NULL AND role <> 'owner'`,
          { userIds: [member.id], communityIds: [community.id] },
          options,
        )

        // Client B: the production admission cannot see the uncommitted ban and commits.
        await admit()
        expect(
          await getCommunityMember(community.id, member.id, { readOnly: false }),
        ).not.toBeNull()
        // Only the admission's own event is committed; the ban's is still invisible.
        expect(await listTestCommunityBanReconciliationIds(community.id, member.id)).toHaveLength(1)

        // Commit A. A serialization failure is retried once through the production ban path.
        const failure: { code?: string } | undefined = await banner
          .commit()
          .catch((err: { code?: string }) => err)
        expect(failure?.code).toBeOneOf([undefined, '40001'])
        committed = failure === undefined
      }
      if (!committed) await banUserFromCommunity(owner, community.id, member.id)

      // The ban is committed: private reads deny the user even if the membership row remains.
      const ban = await getActiveCommunityBan(community.id, member.id, { readOnly: false })
      expect(ban).not.toBeNull()
      const membership = await getCommunityMember(community.id, member.id, { readOnly: false })
      const visibleToUser = !isPrivate
      expect(currentUserCanViewCommunity(member, community, membership, !!ban)).toBe(visibleToUser)
      const { rows } = await read(
        sql`/* admissionRaceRecovery:visible */
        SELECT c.id FROM communities c WHERE c.id = ${community.id} AND `.append(
          communityViewerVisibilitySql(member, true),
        ),
        { readOnly: false },
      )
      expect(rows).toHaveLength(visibleToUser ? 1 : 0)

      // Reconciliation removes whatever membership survived and drains this pair's events.
      for (const id of await listTestCommunityBanReconciliationIds(community.id, member.id))
        expect(await processCommunityBanReconciliation(id)).toBe(true)
      expect(await getCommunityMember(community.id, member.id, { readOnly: false })).toBeNull()
      expect(await listTestCommunityBanReconciliationIds(community.id, member.id)).toEqual([])
    },
  )
})
