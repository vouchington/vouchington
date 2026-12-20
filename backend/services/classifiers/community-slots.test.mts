import { classifierClaimConflict } from '@voucha/test-helpers/data-stores/psql/classifier-slot-race'
import { readFile } from 'node:fs/promises'
import {
  archiveTestCommunity,
  unarchiveTestCommunity,
} from '@voucha/test-helpers/entities/community-archive'
import { describe, expect, it } from 'vitest'
import {
  createTestFamilyMembership,
  createTestSku,
  createTestMembership,
  createTestUser,
  endTestMembershipProjection,
  insertTestCommunity,
  insertTestCommunityMember,
  removeTestCommunityMember,
  updateTestMembershipExpiresAt,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { MAX_CLASSIFIER_SLOTS, moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import {
  claimCommunityClassifierSlot,
  getCommunityClassifierSlot,
  isCommunityClassifierEnabled,
  releaseCommunityClassifierSlot,
} from './community-slots.mts'

async function moderatedCommunity(userId: string) {
  const community = await insertTestCommunity({ createdById: userId })
  await insertTestCommunityMember({ userId, communityId: community.id, role: 'owner' })
  return community
}

describe('community classifier slots', () => {
  it('bounds the eligible position lookup at the configurable plan ceiling', async () => {
    const view = await readFile(
      new URL(
        '../../data-stores/psql/views/2026-11-06-community-classifier-slots.sql',
        import.meta.url,
      ),
      'utf8',
    )
    expect(view.match(/ORDER BY s\.slot_number\s+LIMIT (\d+)\b/i)?.[1]).toBe(
      String(MAX_CLASSIFIER_SLOTS),
    )
  })

  it('preserves a paused slot while a purchased position is unused', async ({ onTestFinished }) => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true, pro_slots: 2 }),
    )
    const user = await createTestUser()
    await createTestMembership({ user_id: user.id, plan: 'pro' })
    const first = await moderatedCommunity(user.id)
    const second = await moderatedCommunity(user.id)
    const third = await moderatedCommunity(user.id)
    expect(await claimCommunityClassifierSlot(user.id, first.id)).toBe('ok')
    await archiveTestCommunity({ communityId: first.id, archivedById: user.id })
    expect(await claimCommunityClassifierSlot(user.id, first.id)).toBe('forbidden')
    expect(await claimCommunityClassifierSlot(user.id, second.id)).toBe('ok')
    await unarchiveTestCommunity(first.id)
    expect(await getCommunityClassifierSlot(user.id, first.id)).toMatchObject({
      active: true,
      owned: true,
      slots: [{ slug: first.slug }, { slug: second.slug }],
    })
    expect(await claimCommunityClassifierSlot(user.id, third.id)).toBe('limit')
  })

  it('keeps every paused allocation at the downgraded limit until explicit release', async ({
    onTestFinished,
  }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const user = await createTestUser()
    await createTestMembership({ user_id: user.id, plan: 'pro' })
    const first = await moderatedCommunity(user.id)
    const second = await moderatedCommunity(user.id)
    const third = await moderatedCommunity(user.id)
    const fourth = await moderatedCommunity(user.id)
    for (const community of [first, second, third, fourth]) {
      expect(await claimCommunityClassifierSlot(user.id, community.id)).toBe('ok')
    }
    expect(await releaseCommunityClassifierSlot(user.id, second.id)).toBe('ok')
    for (const community of [first, third]) {
      await archiveTestCommunity({ communityId: community.id, archivedById: user.id })
    }
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { pro_slots: 3 }))
    expect(await claimCommunityClassifierSlot(user.id, second.id)).toBe('limit')
    for (const community of [first, third]) {
      expect(await getCommunityClassifierSlot(user.id, community.id)).toMatchObject({
        owned: true,
        active: false,
      })
      await unarchiveTestCommunity(community.id)
    }
    expect(await getCommunityClassifierSlot(user.id, second.id)).toMatchObject({
      owned: false,
      slots: [{ slug: first.slug }, { slug: third.slug }, { slug: fourth.slug }],
    })
    expect(await releaseCommunityClassifierSlot(user.id, third.id)).toBe('ok')
    expect(await claimCommunityClassifierSlot(user.id, second.id)).toBe('ok')
    expect(await getCommunityClassifierSlot(user.id, second.id)).toMatchObject({
      slots: [{ slug: first.slug }, { slug: second.slug }, { slug: fourth.slug }],
    })
  })

  it('replays claims and completed moves without consuming another active source', async ({
    onTestFinished,
  }) => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true, plus_slots: 2 }),
    )
    const user = await createTestUser()
    await createTestMembership({ user_id: user.id })
    const first = await moderatedCommunity(user.id)
    const second = await moderatedCommunity(user.id)
    const third = await moderatedCommunity(user.id)
    expect(await claimCommunityClassifierSlot(user.id, first.id)).toBe('ok')
    expect(await claimCommunityClassifierSlot(user.id, first.id)).toBe('ok')
    expect(await claimCommunityClassifierSlot(user.id, second.id)).toBe('ok')
    expect(await claimCommunityClassifierSlot(user.id, third.id, first.slug)).toBe('ok')
    expect(await claimCommunityClassifierSlot(user.id, third.id, first.slug)).toBe('ok')
    expect(await claimCommunityClassifierSlot(user.id, third.id, second.slug)).toBe('occupied')
    expect(await getCommunityClassifierSlot(user.id, third.id)).toMatchObject({
      slots: [{ slug: third.slug }, { slug: second.slug }],
    })
  })

  it('keeps existing dispatch enabled and rejects slot writes before rollout', async ({
    onTestFinished,
  }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: false }))
    const user = await createTestUser()
    const community = await moderatedCommunity(user.id)
    expect(await isCommunityClassifierEnabled(community.id)).toBe(true)
    expect(await claimCommunityClassifierSlot(user.id, community.id)).toBe('disabled')
    expect(await releaseCommunityClassifierSlot(user.id, community.id)).toBe('disabled')
    expect(await getCommunityClassifierSlot(user.id, community.id)).toMatchObject({
      enabled: false,
    })
  })

  it('only spends the final Plus slot once across concurrent community claims', async ({
    onTestFinished,
  }) => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true, plus_slots: 1 }),
    )
    const user = await createTestUser()
    await createTestMembership({ user_id: user.id })
    const communities = [await moderatedCommunity(user.id), await moderatedCommunity(user.id)]
    const outcomes = await Promise.all(
      communities.map(c =>
        claimCommunityClassifierSlot(user.id, c.id).catch(classifierClaimConflict),
      ),
    )
    expect(outcomes.filter(outcome => outcome === 'ok')).toHaveLength(1)
    expect(await Promise.all(communities.map(c => isCommunityClassifierEnabled(c.id)))).toEqual(
      outcomes.map(outcome => outcome === 'ok'),
    )
    expect((await getCommunityClassifierSlot(user.id, communities[0]!.id)).slots).toHaveLength(1)
  })

  it.for(['plus', 'pro'] as const)(
    'keeps sponsorship when a new %s source replaces the membership',
    async (plan, { onTestFinished }) => {
      onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
      const user = await createTestUser()
      const sku = await createTestSku({ plan: 'plus' })
      const original = await createTestFamilyMembership({
        applicationId: sku.provider_application_id,
        expiresAt: new Date(Date.now() + 86_400_000),
        membershipProductId: sku.id,
        membershipProviderProductId: sku.membership_provider_product_id,
        userId: user.id,
      })
      const first = await moderatedCommunity(user.id)
      const second = await moderatedCommunity(user.id)
      expect(await claimCommunityClassifierSlot(user.id, first.id)).toBe('ok')
      expect(await claimCommunityClassifierSlot(user.id, second.id)).toBe('ok')

      await endTestMembershipProjection(original.id)
      const replacement = await createTestMembership({ user_id: user.id, plan })
      expect(replacement.id).not.toBe(original.id)
      expect(await isCommunityClassifierEnabled(first.id)).toBe(true)
      expect(await getCommunityClassifierSlot(user.id, second.id)).toMatchObject({
        active: true,
        owned: true,
        limit: plan === 'plus' ? 2 : 5,
        slots: [{ slug: first.slug }, { slug: second.slug }],
      })
      const other = await createTestUser()
      await createTestMembership({ user_id: other.id })
      await insertTestCommunityMember({
        communityId: first.id,
        userId: other.id,
        role: 'moderator',
      })
      expect(await claimCommunityClassifierSlot(other.id, first.id)).toBe('occupied')
    },
  )

  it('pauses at expiry without waiting for cleanup and allows another moderator to take over', async ({
    onTestFinished,
  }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const user = await createTestUser()
    const other = await createTestUser()
    const membership = await createTestMembership({ user_id: user.id })
    await createTestMembership({ user_id: other.id, plan: 'pro' })
    const community = await moderatedCommunity(user.id)
    expect(await claimCommunityClassifierSlot(other.id, community.id)).toBe('forbidden')
    await insertTestCommunityMember({
      userId: other.id,
      communityId: community.id,
      role: 'moderator',
    })
    expect(await isCommunityClassifierEnabled(community.id)).toBe(false)
    expect(await claimCommunityClassifierSlot(user.id, community.id)).toBe('ok')
    expect(await getCommunityClassifierSlot(user.id, community.id)).toMatchObject({
      limit: 2,
      owned: true,
    })
    expect(await claimCommunityClassifierSlot(other.id, community.id)).toBe('occupied')
    expect(await releaseCommunityClassifierSlot(other.id, community.id)).toBe('not_owned')
    await updateTestMembershipExpiresAt(membership.id, new Date('2020-01-01T00:00:00Z'))
    expect(await isCommunityClassifierEnabled(community.id)).toBe(false)
    expect(await getCommunityClassifierSlot(user.id, community.id)).toMatchObject({
      limit: 0,
      slots: [],
    })
    expect(await claimCommunityClassifierSlot(other.id, community.id)).toBe('ok')
    expect(await getCommunityClassifierSlot(other.id, community.id)).toMatchObject({
      limit: 5,
      owned: true,
    })
    expect(await releaseCommunityClassifierSlot(user.id, community.id)).toBe('not_owned')
    expect(await isCommunityClassifierEnabled(community.id)).toBe(true)
    await removeTestCommunityMember(community.id, other.id)
    expect(await isCommunityClassifierEnabled(community.id)).toBe(false)
  })

  it('moves a slot at the limit, preserves it on stale moves, and releases it', async ({
    onTestFinished,
  }) => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true, plus_slots: 1 }),
    )
    const user = await createTestUser()
    const first = await moderatedCommunity(user.id)
    const second = await moderatedCommunity(user.id)
    expect(await claimCommunityClassifierSlot(user.id, first.id)).toBe('forbidden')
    await createTestMembership({ user_id: user.id })
    expect(await claimCommunityClassifierSlot(user.id, first.id)).toBe('ok')
    expect(await claimCommunityClassifierSlot(user.id, second.id)).toBe('limit')
    expect(await claimCommunityClassifierSlot(user.id, second.id, second.slug)).toBe('not_owned')
    expect(await isCommunityClassifierEnabled(first.id)).toBe(true)
    expect(await claimCommunityClassifierSlot(user.id, second.id, first.slug)).toBe('ok')
    expect(await isCommunityClassifierEnabled(first.id)).toBe(false)
    expect(await isCommunityClassifierEnabled(second.id)).toBe(true)
    expect(await releaseCommunityClassifierSlot(user.id, second.id)).toBe('ok')
    expect(await isCommunityClassifierEnabled(second.id)).toBe(false)
  })

  it('keeps the lowest eligible positions after a downgrade and allows paused slots to be released', async ({
    onTestFinished,
  }) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const user = await createTestUser()
    await createTestMembership({ user_id: user.id, plan: 'pro' })
    const first = await moderatedCommunity(user.id)
    const second = await moderatedCommunity(user.id)
    const third = await moderatedCommunity(user.id)
    expect(await claimCommunityClassifierSlot(user.id, first.id)).toBe('ok')
    expect(await claimCommunityClassifierSlot(user.id, second.id)).toBe('ok')
    expect(await claimCommunityClassifierSlot(user.id, third.id)).toBe('ok')
    expect(await releaseCommunityClassifierSlot(user.id, first.id)).toBe('ok')
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { pro_slots: 1 }))
    expect(await isCommunityClassifierEnabled(second.id)).toBe(true)
    expect(await isCommunityClassifierEnabled(third.id)).toBe(false)
    expect(await getCommunityClassifierSlot(user.id, third.id)).toMatchObject({
      owned: true,
      active: false,
      slots: [{ slug: second.slug, name: second.name }],
    })
    expect(await releaseCommunityClassifierSlot(user.id, third.id)).toBe('ok')
    expect(await isCommunityClassifierEnabled(second.id)).toBe(true)
  })
})
