import { archiveCommunities, unarchiveCommunity } from '../communities/archive.mts'
import { getCommunityMember } from '../communities/members/get.mts'
import { removeMember } from '../communities/members/remove.mts'
import {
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
import {
  claimCommunityClassifierSlot,
  getCommunityClassifierSlot,
  isCommunityClassifierEnabled,
} from './community-slots.mts'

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

  it('claims a vacant slot while an unrelated member insert overlaps it', async ({
    onTestFinished,
  }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const moderator = await createTestUser()
    await createTestMembership({ user_id: moderator.id })
    const target = await moderatedCommunity(moderator.id)
    const unrelated = await moderatedCommunity(moderator.id)
    const member = await createTestUser()

    onTestFinished(overlapClassifierClaimWithUnrelatedMemberInsert(unrelated.id, member.id))
    expect(await claimCommunityClassifierSlot(moderator.id, target.id)).toBe('ok')
    // Without this, the claim would also pass if the overlapping insert never ran.
    expect(await getCommunityMember(unrelated.id, member.id)).toMatchObject({ role: 'member' })
  })

  it.for(['remove', 'archive'] as const)(
    'keeps capacity free when %s commits while the claim inserts',
    async (trigger, { onTestFinished }) => {
      onTestFinished(
        overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true, plus_slots: 1 }),
      )
      const owner = await createTestUser()
      const moderator = await createTestUser()
      await createTestMembership({ user_id: moderator.id })
      await createTestMembership({ user_id: owner.id })
      const lost = await moderatedCommunity(owner.id)
      await insertTestCommunityMember({
        communityId: lost.id,
        userId: moderator.id,
        role: 'moderator',
      })
      const kept = await moderatedCommunity(moderator.id)
      const claim = await raceClassifierClaimWithAccessLoss(
        lost.id,
        moderator.id,
        () => claimCommunityClassifierSlot(moderator.id, lost.id),
        async () => {
          if (trigger === 'remove') await removeMember(owner.id, lost, moderator.id)
          else await archiveCommunities([lost.id], owner.id)
        },
      )
      expect(claim).toBe('ok')
      expect(await isCommunityClassifierEnabled(lost.id)).toBe(false)
      expect(await getCommunityClassifierSlot(moderator.id, kept.id)).toMatchObject({ used: 0 })
      expect(await claimCommunityClassifierSlot(moderator.id, kept.id)).toBe('ok')
      // Regaining access must not bring the old row back ahead of the newer claim.
      if (trigger === 'remove') {
        await insertTestCommunityMember({
          communityId: lost.id,
          userId: moderator.id,
          role: 'moderator',
        })
      } else await unarchiveCommunity(lost.id)
      expect(await isCommunityClassifierEnabled(kept.id)).toBe(true)
      expect(await claimCommunityClassifierSlot(owner.id, lost.id)).toBe('ok')
    },
  )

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
      claimCommunityClassifierSlot(first.id, target.id),
      claimCommunityClassifierSlot(second.id, target.id),
    ])
    expect(outcomes.toSorted()).toEqual(['occupied', 'ok'])
  })
})
