import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  withTestMembershipGrantLocked,
  createTestAdminGrantMembership,
  createTestSku,
  createTestUser,
  getTestMembershipGrant,
  getTestGrantQueue,
  getTestMembershipEntitlementEffects,
  getTestMembershipEntitlementEffectsForGrant,
  setTestMembershipGrantRemainingMilliseconds,
  updateTestMembershipExpiresAt,
} from '@voucha/test-helpers'
import { spyOnMembershipEntitlementAdmission } from '../../../test-helpers/membership-entitlement-admission.mts'
import { createMembership } from '../create.mts'
import { getMembershipByUserId, getMembershipHistory } from '../get.mts'
import { CompletedMembershipGrantError, revokeMembershipGrant } from './revoke.mts'

describe('revokeMembershipGrant', () => {
  it('returns a retryable conflict when the grant row stays locked', async () => {
    const admin = await createTestUser({ administrator: true })
    const member = await createTestUser()
    const sku = await createTestSku({ plan: 'plus' })
    const { grantId } = await activeGrant(admin, member, sku)
    await withTestMembershipGrantLocked(grantId, async () => {
      await expect(
        revokeMembershipGrant(admin.id, grantId, 'incorrect grant'),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: 'MEMBERSHIP_GRANT_BUSY',
        cause: { code: '55P03' },
      })
    })
    await expect(
      revokeMembershipGrant(admin.id, grantId, 'incorrect grant'),
    ).resolves.toMatchObject({ alreadyRevoked: false })
  })

  it.each([
    ['empty', ''],
    ['reason longer than 1000 characters', 'x'.repeat(1001)],
  ])('rejects a %s revocation reason', async (_description, reason) => {
    await expect(revokeMembershipGrant('admin-id', 'grant-id', reason)).rejects.toThrow(
      'Revocation reason must be 1-1000 characters',
    )
  })

  it('revokes a paused grant without changing the active projection and returns its stored result on replay', async () => {
    const grantor = await createTestUser({ administrator: true })
    const revoker = await createTestUser({ administrator: true })
    const member = await createTestUser()
    const activeSku = await createTestSku({ plan: 'plus' })
    const { grantId } = await activeGrant(grantor, member, activeSku)
    const directSku = await createTestSku({ plan: 'pro', interval: 'yearly' })
    await createMembership({
      userId: member.id,
      plan: 'pro',
      skuId: directSku.id,
      stripeSubscriptionId: `sub_revoke_paused_${randomUUID()}`,
    })
    const beforeHistory = (await getMembershipHistory(member.id)).results

    const revoked = await revokeMembershipGrant(revoker.id, grantId, 'incorrect grant')

    expect(revoked).toMatchObject({
      grantId,
      userId: member.id,
      alreadyRevoked: false,
    })
    await expect(getMembershipByUserId(member.id)).resolves.toMatchObject({
      plan: 'pro',
      status: 'active',
    })
    await expect(getMembershipHistory(member.id).then(page => page.results)).resolves.toEqual(
      beforeHistory,
    )
    await expect(getTestMembershipGrant(grantId)).resolves.toMatchObject({
      revoked_by_id: revoker.id,
      revocation_reason: 'incorrect grant',
      source_cancelled_at: revoked?.revokedAt,
    })

    const replayed = await revokeMembershipGrant(grantor.id, grantId, 'different reason')

    expect(replayed).toMatchObject({
      grantId,
      userId: member.id,
      alreadyRevoked: true,
      revokedAt: revoked?.revokedAt,
    })
    await expect(getTestMembershipGrant(grantId)).resolves.toMatchObject({
      revoked_by_id: revoker.id,
      revocation_reason: 'incorrect grant',
    })
  })

  it('dispatches elapsed entitlement effects when replaying an already revoked grant', async () => {
    const admin = await createTestUser({ administrator: true })
    const member = await createTestUser()
    const activeSku = await createTestSku({ plan: 'plus' })
    const { grantId } = await activeGrant(admin, member, activeSku)
    await revokeMembershipGrant(admin.id, grantId, 'revoke before replay')
    const active = await activeGrant(admin, member, activeSku)
    await updateTestMembershipExpiresAt(active.id, new Date('2020-01-01T00:00:00.000Z'))
    const queue = spyOnMembershipEntitlementAdmission()
    let replayed: Awaited<ReturnType<typeof revokeMembershipGrant>>
    try {
      replayed = await revokeMembershipGrant(admin.id, grantId, 'replayed reason is retained')
      await expect(queue.admittedCount()).resolves.toBe(1)
    } finally {
      queue.restore()
    }

    expect(replayed).toMatchObject({ alreadyRevoked: true })
    await expect(getMembershipHistory(member.id).then(page => page.results)).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({ change_type: 'expiration' })]),
    )
  })

  it('revokes an active grant after a direct term supersedes its projection', async () => {
    const admin = await createTestUser({ administrator: true })
    const member = await createTestUser()
    const grantSku = await createTestSku({ plan: 'plus' })
    const grant = await activeGrant(admin, member, grantSku)
    const directSku = await createTestSku({ plan: 'pro', interval: 'yearly' })
    const subscriptionId = `sub_revoke_superseded_${randomUUID()}`
    await createMembership({
      userId: member.id,
      plan: 'pro',
      skuId: directSku.id,
      stripeSubscriptionId: subscriptionId,
    })
    const effectsBeforeRevocation = await getTestMembershipEntitlementEffectsForGrant(grant.grantId)

    const revoked = await revokeMembershipGrant(admin.id, grant.grantId, 'grant no longer applies')

    expect(revoked).toMatchObject({
      grantId: grant.grantId,
      alreadyRevoked: false,
    })
    await expect(getMembershipByUserId(member.id)).resolves.toMatchObject({
      plan: 'pro',
      status: 'active',
      stripe_subscription_id: subscriptionId,
    })
    await expect(getTestMembershipGrant(grant.grantId)).resolves.toMatchObject({
      activation_ended_at: expect.any(Date),
      revoked_by_id: admin.id,
      revocation_reason: 'grant no longer applies',
      source_cancelled_at: expect.any(Date),
    })
    await expect(getMembershipHistory(member.id).then(page => page.results)).resolves.not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          change_type: 'admin_revoke',
          membership_grant_id: grant.grantId,
        }),
      ]),
    )
    await expect(getTestMembershipEntitlementEffectsForGrant(grant.grantId)).resolves.toEqual(
      effectsBeforeRevocation,
    )
  })

  it('serializes concurrent revocations with one durable revocation time', async () => {
    const firstAdmin = await createTestUser({ administrator: true })
    const secondAdmin = await createTestUser({ administrator: true })
    const member = await createTestUser()
    const sku = await createTestSku({ plan: 'plus' })
    const grant = await activeGrant(firstAdmin, member, sku)

    const results = await Promise.all([
      revokeMembershipGrant(firstAdmin.id, grant.grantId, 'first revocation'),
      revokeMembershipGrant(secondAdmin.id, grant.grantId, 'second revocation'),
    ])

    const winnerIndex = results.findIndex(result => !result?.alreadyRevoked)
    const winner = results.find(result => !result?.alreadyRevoked)
    const replay = results.find(result => result?.alreadyRevoked)
    if (!winner || !replay) throw new Error('Expected one revocation winner and one replay')
    expect(replay.revokedAt).toEqual(winner.revokedAt)
    const persisted = (await getTestMembershipGrant(grant.grantId))!
    expect(persisted).toMatchObject({
      revoked_at: winner.revokedAt,
      revoked_by_id: winnerIndex === 0 ? firstAdmin.id : secondAdmin.id,
    })
    expect(persisted.activation_started_at!.getTime()).toBeLessThanOrEqual(
      persisted.revoked_at!.getTime(),
    )
    expect(persisted.source_cancelled_at!.getTime()).toBeGreaterThanOrEqual(
      persisted.source_effective_at.getTime(),
    )
  })

  it('records a revocation time on the grant', async () => {
    const admin = await createTestUser({ administrator: true })
    const member = await createTestUser()
    const sku = await createTestSku({ plan: 'plus' })
    const grant = await activeGrant(admin, member, sku)

    const result = await revokeMembershipGrant(admin.id, grant.grantId, 'revoke after lock')

    expect(result).toMatchObject({ grantId: grant.grantId, alreadyRevoked: false })
    expect((await getTestMembershipGrant(grant.grantId))?.revoked_at).toEqual(result?.revokedAt)
  })

  it('closes the active grant and emits a revocation', async () => {
    const admin = await createTestUser({ administrator: true })
    const member = await createTestUser()
    const firstSku = await createTestSku({ plan: 'plus' })
    await activeGrant(admin, member, firstSku)
    const [firstGrantId] = (await getTestGrantQueue(member.id)).grant_ids
    const revoked = await revokeMembershipGrant(admin.id, firstGrantId!, 'duplicate grant')

    expect(revoked).toMatchObject({
      grantId: firstGrantId,
      userId: member.id,
      alreadyRevoked: false,
    })
    await expect(getMembershipByUserId(member.id)).resolves.toBeNull()
    const history = (await getMembershipHistory(member.id)).results
    const revocation = history.find(change => change.change_type === 'admin_revoke')
    if (!revocation) throw new Error('Expected revocation change')
    expect(revocation).toMatchObject({ note: 'duplicate grant' })
    await expect(getTestMembershipEntitlementEffects(revocation.id)).resolves.toEqual([
      expect.objectContaining({ membership_change_id: revocation.id, user_id: member.id }),
    ])
  })

  it('wakes the expiration outbox but creates no revoke change for a completed revocation', async () => {
    const admin = await createTestUser({ administrator: true })
    const member = await createTestUser()
    const directSku = await createTestSku({ plan: 'plus' })
    const active = await activeGrant(admin, member, directSku)
    const grantId = active.grantId
    const before = (await getMembershipHistory(member.id)).results
    await updateTestMembershipExpiresAt(active.id, new Date('2020-01-01T00:00:00.000Z'))
    await setTestMembershipGrantRemainingMilliseconds(grantId, 0.5)

    await expect(revokeMembershipGrant(admin.id, grantId, 'too late')).rejects.toBeInstanceOf(
      CompletedMembershipGrantError,
    )
    const history = (await getMembershipHistory(member.id)).results
    expect(history).toHaveLength(before.length + 1)
    const expiration = history.find(change => change.change_type === 'expiration')
    expect(expiration).toBeDefined()
    await expect(getTestMembershipEntitlementEffects(expiration!.id)).resolves.toHaveLength(1)
    expect(history).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ change_type: 'admin_revoke' })]),
    )
  })
})

function activeGrant(admin: { id: string }, member: { id: string }, sku: { id: string }) {
  return createTestAdminGrantMembership({
    grantedById: admin.id,
    productId: sku.id,
    userId: member.id,
  })
}
