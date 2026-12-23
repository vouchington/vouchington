import { archiveCommunities } from '../communities/archive.mts'
import { removeMember } from '../communities/members/remove.mts'
import { banUserFromCommunity } from '../communities/bans/create.mts'
import { getActiveCommunityBan } from '../communities/bans/get.mts'
import {
  classifierClaimConflict,
  overlapClassifierClaimWithUnrelatedMemberInsert,
  raceClassifierClaimWithAccessLoss,
} from '@voucha/test-helpers/data-stores/psql/classifier-slot-race'
import { describe, expect, it } from 'vitest'
import { interceptPostgresTransactionQueriesForTest } from '@voucha/test-helpers/injected-transaction-queries'
import {
  createTestMembership,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { claimCommunityClassifierSlot, getCommunityClassifierSlot } from './community-slots.mts'

async function moderatedCommunity(userId: string) {
  const community = await insertTestCommunity({ createdById: userId })
  await insertTestCommunityMember({ userId, communityId: community.id, role: 'owner' })
  return community
}

describe('community classifier slot races', () => {
  it.for(['member', 'moderator', 'archive'] as const)(
    'claims a vacant slot after an unrelated %s change before the insert',
    async (trigger, { onTestFinished }) => {
      onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
      const sponsor = await createTestUser()
      await createTestMembership({ user_id: sponsor.id })
      const target = await moderatedCommunity(sponsor.id)
      const owner = await createTestUser()
      const other = await moderatedCommunity(owner.id)
      const member = await createTestUser()
      await insertTestCommunityMember({
        communityId: other.id,
        userId: member.id,
        role: trigger === 'moderator' ? 'moderator' : 'member',
      })
      let completed = false
      const restore = interceptPostgresTransactionQueriesForTest(
        (statement, values) =>
          statement.includes('/* claimCommunityClassifierSlot */') && values[0] === target.id,
        async () => {
          // Archive registers post-commit actions on its original transaction handle.
          restore()
          if (trigger === 'archive') {
            const [archived] = await archiveCommunities([other.id], owner.id)
            completed = archived?.id === other.id
          } else {
            await removeMember(owner.id, other, member.id)
            completed = true
          }
        },
      )
      onTestFinished(restore)
      const result = await claimCommunityClassifierSlot(sponsor.id, target.id)
      expect(completed).toBe(true)
      expect(result).toBe('ok')
    },
  )

  it('leaves a banned moderator without a slot when their claim overlaps the ban', async ({
    onTestFinished,
  }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const owner = await createTestUser()
    const community = await moderatedCommunity(owner.id)
    const moderator = await createTestUser()
    await createTestMembership({ user_id: moderator.id })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: moderator.id,
      role: 'moderator',
    })

    await expect(
      raceClassifierClaimWithAccessLoss(
        community.id,
        moderator.id,
        () => claimCommunityClassifierSlot(moderator.id, community.id),
        async () => {
          await banUserFromCommunity(owner, community.id, moderator.id)
        },
      ),
    ).rejects.toMatchObject({ status: 409 })

    // A ban that lost with 40001 is a 409 too, so prove the claim is what was refused.
    expect(await getActiveCommunityBan(community.id, moderator.id)).not.toBeNull()
    expect(await getCommunityClassifierSlot(moderator.id, community.id)).toMatchObject({
      owned: false,
      used: 0,
    })
  })

  it('lets unrelated moderators claim different communities concurrently', async ({
    onTestFinished,
  }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const first = await createTestUser()
    const second = await createTestUser()
    await createTestMembership({ user_id: first.id })
    await createTestMembership({ user_id: second.id })
    const target = await moderatedCommunity(first.id)
    const other = await moderatedCommunity(second.id)
    onTestFinished(
      interceptPostgresTransactionQueriesForTest(
        (statement, values) =>
          statement.includes('/* claimCommunityClassifierSlot */') && values[0] === target.id,
        async () => {
          expect(await claimCommunityClassifierSlot(second.id, other.id)).toBe('ok')
        },
      ),
    )
    expect(await claimCommunityClassifierSlot(first.id, target.id)).toBe('ok')
  })

  it('reports a conflict when an unrelated member insert forces a serialization failure', async ({
    onTestFinished,
  }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const moderator = await createTestUser()
    await createTestMembership({ user_id: moderator.id })
    const target = await moderatedCommunity(moderator.id)
    const unrelated = await moderatedCommunity(moderator.id)
    const member = await createTestUser()

    onTestFinished(overlapClassifierClaimWithUnrelatedMemberInsert(unrelated.id, member.id))
    await expect(claimCommunityClassifierSlot(moderator.id, target.id)).rejects.toMatchObject({
      status: 409,
      cause: { code: '40001' },
    })
  })

  it('returns 409 on the first serialization failure', async ({ onTestFinished }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const moderator = await createTestUser()
    await createTestMembership({ user_id: moderator.id })
    const target = await moderatedCommunity(moderator.id)
    let attempts = 0
    onTestFinished(
      interceptPostgresTransactionQueriesForTest(
        (statement, values) =>
          statement.includes('/* claimCommunityClassifierSlot */') && values[0] === target.id,
        async () => {
          attempts += 1
          throw Object.assign(new Error('Serialization failure'), { code: '40001' })
        },
      ),
    )

    await expect(claimCommunityClassifierSlot(moderator.id, target.id)).rejects.toMatchObject({
      status: 409,
    })
    expect(attempts).toBe(1)
  })

  it('gives one moderator the free slot when two moderators claim it', async ({
    onTestFinished,
  }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const first = await createTestUser()
    const second = await createTestUser()
    await createTestMembership({ user_id: first.id })
    await createTestMembership({ user_id: second.id })
    const target = await moderatedCommunity(first.id)
    await insertTestCommunityMember({
      communityId: target.id,
      userId: second.id,
      role: 'moderator',
    })

    const outcomes = await Promise.all([
      claimCommunityClassifierSlot(first.id, target.id).catch(classifierClaimConflict),
      claimCommunityClassifierSlot(second.id, target.id).catch(classifierClaimConflict),
    ])
    expect(outcomes.filter(result => result === 'ok')).toHaveLength(1)
    expect(['occupied', 'conflict']).toContain(outcomes.find(result => result !== 'ok'))
  })
})
