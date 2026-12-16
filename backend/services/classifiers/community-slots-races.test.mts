import { overlapClassifierClaimWithUnrelatedMemberInsert } from '@voucha/test-helpers/data-stores/psql/classifier-slot-race'
import { describe, expect, it } from 'vitest'
import {
  createTestMembership,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { claimCommunityClassifierSlot } from './community-slots.mts'

async function moderatedCommunity(userId: string) {
  const community = await insertTestCommunity({ createdById: userId })
  await insertTestCommunityMember({ userId, communityId: community.id, role: 'owner' })
  return community
}

describe('community classifier slot races', () => {
  it('claims a free slot despite an unrelated member insert', async ({ onTestFinished }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const moderator = await createTestUser()
    await createTestMembership({ user_id: moderator.id })
    const target = await moderatedCommunity(moderator.id)
    const unrelated = await moderatedCommunity(moderator.id)
    const member = await createTestUser()

    onTestFinished(overlapClassifierClaimWithUnrelatedMemberInsert(unrelated.id, member.id))
    expect(await claimCommunityClassifierSlot(moderator.id, target.id)).toBe('ok')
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
      claimCommunityClassifierSlot(first.id, target.id),
      claimCommunityClassifierSlot(second.id, target.id),
    ])
    expect(outcomes.toSorted()).toEqual(['occupied', 'ok'])
  })
})
