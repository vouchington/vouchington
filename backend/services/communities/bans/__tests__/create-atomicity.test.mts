import { beforeAll, describe, expect, it } from 'vitest'
import {
  createTestUser,
  getModeratorActionRowsForTest,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { rejectPostgresWriteForTest } from '@voucha/test-helpers/injected-failures'
import { runCleanupBehindTestWrite } from '@voucha/test-helpers/postgres-client-lock-observer'
import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { findOpenCaseForEntity } from '@services/moderation-cases'
import type { PrivateUser } from '@services/users/types'
import type { Community } from '../../types.mts'
import { getCommunityMember } from '../../members/get.mts'
import { insertApprovedCommunityMember } from '../../members/insert-approved.mts'
import { banUserFromCommunity } from '../create.mts'
import { claimCommunityAdmission } from '../claim-admission.mts'
import { getActiveCommunityBan } from '../get.mts'
import { reconcileBannedCommunityMembership } from '../reconcile-membership.mts'

describe('banUserFromCommunity transaction atomicity', () => {
  let owner: PrivateUser
  let community: Community

  beforeAll(async () => {
    owner = await createTestUser()
    community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  })

  it('keeps a same-pair claim exclusive until its transaction finishes', async () => {
    const user = await createTestUser()
    await runCleanupBehindTestWrite(
      'claimCommunityAdmission',
      query => claimCommunityAdmission(community.id, user.id, query),
      async () => {
        await using query = await beginTransaction()
        await claimCommunityAdmission(community.id, user.id, query)
        await query.commit()
      },
    )

    const { rows } = await write(sql`/* checkCommunityAdmissionClaim */
      SELECT user_id FROM community_admission_claims
      WHERE community_id = ${community.id} AND user_id = ${user.id}`)
    expect(rows).toHaveLength(0)
  })

  it('rejects a banned applicant at the membership write boundary', async () => {
    const applicant = await createTestUser()
    await insertTestCommunityBan({
      communityId: community.id,
      userId: applicant.id,
      bannedById: owner.id,
    })

    await expect(
      insertApprovedCommunityMember(community.id, applicant.id, owner.id, {}),
    ).rejects.toMatchObject({ status: 403, code: 'COMMUNITY_BANNED' })
    expect(await getCommunityMember(community.id, applicant.id)).toBeNull()
  })

  it('reconciles a committed ban and membership for one user', async () => {
    const [member, otherMember] = await Promise.all([createTestUser(), createTestUser()])
    // Construct the inconsistent state directly so this test only exercises its repair.
    await insertTestCommunityMember({ communityId: community.id, userId: member.id })
    await insertTestCommunityMember({ communityId: community.id, userId: otherMember.id })
    await insertTestCommunityBan({
      communityId: community.id,
      userId: member.id,
      bannedById: owner.id,
    })

    await reconcileBannedCommunityMembership(community.id, member.id)
    await reconcileBannedCommunityMembership(community.id, member.id)

    expect(await getCommunityMember(community.id, member.id)).toBeNull()
    expect(await getCommunityMember(community.id, otherMember.id)).not.toBeNull()
  })

  it('leaves a member in place after their ban is lifted', async () => {
    const member = await createTestUser()
    await insertTestCommunityBan({
      communityId: community.id,
      userId: member.id,
      bannedById: owner.id,
      liftedAt: new Date(),
      liftedById: owner.id,
    })
    await insertTestCommunityMember({ communityId: community.id, userId: member.id })

    await reconcileBannedCommunityMembership(community.id, member.id)

    expect(await getCommunityMember(community.id, member.id)).not.toBeNull()
  })

  it('rolls back ban and kick when recordModeratorAction fails inside the transaction', async () => {
    const member = await createTestUser()
    await insertTestCommunityMember({ communityId: community.id, userId: member.id })

    const restore = rejectPostgresWriteForTest(
      '/* recordModeratorAction',
      new Error('injected moderator action failure'),
      values => values.some(value => typeof value === 'string' && value.includes(member.id)),
    )
    await expect(
      banUserFromCommunity(owner, community.id, member.id, { reason: 'atomic modlog' }).finally(
        restore,
      ),
    ).rejects.toThrow('injected moderator action failure')

    expect(await getActiveCommunityBan(community.id, member.id)).toBeNull()
    expect(await getCommunityMember(community.id, member.id)).not.toBeNull()
    expect(await findOpenCaseForEntity({ entityType: 'user', entityId: member.id })).toBeNull()
    const actions = await getModeratorActionRowsForTest({
      actorId: owner.id,
      communityId: community.id,
    })
    expect(actions.filter(action => action.target_user_id === member.id)).toHaveLength(0)
  })

  it('rolls back ban, kick, and modlog when maybeResolveCase fails inside the transaction', async () => {
    const [admin, member] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    await insertTestCommunityMember({ communityId: community.id, userId: member.id })

    const restore = rejectPostgresWriteForTest(
      '/* maybeResolveCases',
      new Error('injected case resolution failure'),
      values => values.some(value => value === admin.id),
    )
    await expect(
      banUserFromCommunity(admin, community.id, member.id, { reason: 'atomic case' }).finally(
        restore,
      ),
    ).rejects.toThrow('injected case resolution failure')

    expect(await getActiveCommunityBan(community.id, member.id)).toBeNull()
    expect(await getCommunityMember(community.id, member.id)).not.toBeNull()
    expect(await findOpenCaseForEntity({ entityType: 'user', entityId: member.id })).toBeNull()
    const actions = await getModeratorActionRowsForTest({
      actorId: admin.id,
      communityId: community.id,
    })
    expect(actions.filter(action => action.target_user_id === member.id)).toHaveLength(0)

    const ban = await banUserFromCommunity(admin, community.id, member.id, {
      reason: 'atomic case',
    })
    expect(ban.user_id).toBe(member.id)
    expect(await findOpenCaseForEntity({ entityType: 'user', entityId: member.id })).toBeNull()
    const recorded = await getModeratorActionRowsForTest({
      actorId: admin.id,
      communityId: community.id,
    })
    expect(recorded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action_type: 'ban',
          target_user_id: member.id,
          community_id: community.id,
        }),
      ]),
    )
  })
})
