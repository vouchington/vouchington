import { beforeAll, describe, expect, it } from 'vitest'
import {
  createTestUser,
  getModeratorActionRowsForTest,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
  listTestCommunityBanReconciliationIds,
  removeTestCommunityMember,
} from '@voucha/test-helpers'
import {
  rejectPostgresWriteForTest,
  runBeforePostgresStatementForTest,
} from '@voucha/test-helpers/injected-failures'
import {
  findMostRecentCaseForEntity,
  findOpenCaseForEntity,
  openOrGetOpenCase,
} from '@services/moderation-cases'
import type { PrivateUser } from '@services/users/types'
import type { Community } from '../../types.mts'
import { getCommunityMember } from '../../members/get.mts'
import { insertApprovedCommunityMember } from '../../members/insert-approved.mts'
import { joinCommunity } from '../../members/join.mts'
import { banUserFromCommunity } from '../create.mts'
import { getActiveCommunityBan } from '../get.mts'
import { liftCommunityBan } from '../lift.mts'
import { processCommunityBanReconciliation } from '../reconcile-membership.mts'

describe('banUserFromCommunity transaction atomicity', () => {
  let owner: PrivateUser
  let community: Community

  beforeAll(async () => {
    owner = await createTestUser()
    community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  })

  it('denies a moderator removed after the replica membership lookup', async () => {
    const [moderator, target] = await Promise.all([createTestUser(), createTestUser()])
    await insertTestCommunityMember({
      communityId: community.id,
      userId: moderator.id,
      role: 'moderator',
    })
    const membership = await insertTestCommunityMember({
      communityId: community.id,
      userId: target.id,
    })

    // Commit the removal on another connection before the first SELECT takes the ban snapshot.
    const restore = runBeforePostgresStatementForTest(
      '/* preferTupleSerializableLocks */',
      async () => {
        await removeTestCommunityMember(community.id, moderator.id)
      },
    )
    await expect(
      banUserFromCommunity(moderator, community.id, target.id).finally(restore),
    ).rejects.toMatchObject({ status: 403, message: 'Forbidden' })

    expect(await getCommunityMember(community.id, moderator.id)).toBeNull()
    expect(await getActiveCommunityBan(community.id, target.id)).toBeNull()
    expect(await getCommunityMember(community.id, target.id)).toMatchObject({
      id: membership.id,
      role: 'member',
    })
  })

  it('blocks admission when the ban commits first', async () => {
    const user = await createTestUser()
    await banUserFromCommunity(owner, community.id, user.id)

    await expect(joinCommunity(user.id, community)).rejects.toMatchObject({
      status: 403,
      code: 'COMMUNITY_BANNED',
    })
    expect(await getCommunityMember(community.id, user.id)).toBeNull()
    expect(await listTestCommunityBanReconciliationIds(community.id, user.id)).toHaveLength(1)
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

  it('reconciles an admitted member from the outbox and safely replays the event', async () => {
    const [member, otherMember] = await Promise.all([createTestUser(), createTestUser()])
    await joinCommunity(member.id, community)
    await insertTestCommunityMember({ communityId: community.id, userId: otherMember.id })
    // Leave the committed membership in place to exercise the worker's repair directly.
    await insertTestCommunityBan({
      communityId: community.id,
      userId: member.id,
      bannedById: owner.id,
    })

    const [id] = await listTestCommunityBanReconciliationIds(community.id, member.id)
    expect(id).toBeDefined()
    expect(await processCommunityBanReconciliation(id!)).toBe(true)
    expect(await processCommunityBanReconciliation(id!)).toBe(false)

    expect(await getCommunityMember(community.id, member.id)).toBeNull()
    expect(await getCommunityMember(community.id, otherMember.id)).not.toBeNull()
  })

  it('leaves a member in place after their ban is lifted', async () => {
    const member = await createTestUser()
    const ban = await banUserFromCommunity(owner, community.id, member.id)
    await liftCommunityBan(owner, community.id, ban.id)
    await joinCommunity(member.id, community)

    const pending = await listTestCommunityBanReconciliationIds(community.id, member.id)
    expect(pending).toHaveLength(2)
    expect(await processCommunityBanReconciliation(pending[0]!)).toBe(true)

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
    expect(await listTestCommunityBanReconciliationIds(community.id, member.id)).toEqual([])
    expect(await getCommunityMember(community.id, member.id)).not.toBeNull()
    expect(
      await findMostRecentCaseForEntity({ entityType: 'user', entityId: member.id }),
    ).toBeNull()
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
    // Only a case that is already open goes through maybeResolveCase.
    const entity = { entityType: 'user', entityId: member.id } as const
    const openCaseId = await openOrGetOpenCase(entity)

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
    expect(await findOpenCaseForEntity(entity)).toMatchObject({ id: openCaseId })
    const actions = await getModeratorActionRowsForTest({
      actorId: admin.id,
      communityId: community.id,
    })
    expect(actions.filter(action => action.target_user_id === member.id)).toHaveLength(0)

    const ban = await banUserFromCommunity(admin, community.id, member.id, {
      reason: 'atomic case',
    })
    expect(ban).toMatchObject({ user_id: member.id, case_id: openCaseId })
    expect(await findOpenCaseForEntity(entity)).toBeNull()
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
