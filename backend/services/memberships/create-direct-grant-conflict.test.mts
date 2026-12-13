import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestFamilyMembership,
  createTestMembership,
  endTestMembershipProjection,
  getTestMembershipGrant,
  createTestSku,
  createTestUser,
  getTestGrantQueue,
  getTestMembershipRaw,
} from '@voucha/test-helpers'
import { updateTestMembershipExpiresAtRelativeToDatabaseNow } from '@voucha/test-helpers/entities/membership-expiry'
import { createMembership, grantMembership } from './create.mts'
import { CompletedMembershipGrantError, revokeMembershipGrant } from './grants/revoke.mts'
import { getMembershipByUserId } from './get.mts'

describe('administrator grant conflicts', () => {
  async function coverGrantWithFamilyAccess(scenario: 'elapsed' | 'remaining') {
    const admin = await createTestUser({ administrator: true })
    const user = await createTestUser()
    const sku = await createTestSku({ plan: 'plus', provider_application_id: randomUUID() })
    const covered = await createTestMembership({
      user_id: user.id,
      stripe_subscription_id: null,
      effective_at: new Date(Date.now() - (scenario === 'elapsed' ? 367 : 2) * 86_400_000),
    })
    const [coveredGrantId] = (await getTestGrantQueue(user.id)).grant_ids
    await endTestMembershipProjection(covered.id)
    if (scenario === 'elapsed')
      await updateTestMembershipExpiresAtRelativeToDatabaseNow(covered.id, -86_400_000)
    const family = await createTestFamilyMembership({
      applicationId: sku.provider_application_id,
      expiresAt: new Date(Date.now() + 86_400_000),
      membershipProductId: sku.id,
      membershipProviderProductId: sku.membership_provider_product_id,
      userId: user.id,
    })
    return { admin, user, sku, family, coveredGrantId, covered }
  }
  it('expires a spent covered grant at its deadline and rejects revocation', async () => {
    const { admin, user, family, coveredGrantId, covered } =
      await coverGrantWithFamilyAccess('elapsed')
    const deadline = (await getTestMembershipRaw(covered.id))!.expires_at
    expect(deadline).toBeInstanceOf(Date)
    await expect(
      revokeMembershipGrant(admin.id, coveredGrantId!, 'too late'),
    ).rejects.toBeInstanceOf(CompletedMembershipGrantError)
    await expect(getTestMembershipGrant(coveredGrantId!)).resolves.toMatchObject({
      activation_ended_at: deadline,
      source_expired_at: deadline,
      revoked_at: null,
    })
    await expect(getMembershipByUserId(user.id)).resolves.toMatchObject({
      id: family.id,
      status: 'active',
    })
  })

  it('revokes a covered grant without ending family access', async () => {
    const { admin, user, family, coveredGrantId } = await coverGrantWithFamilyAccess('remaining')
    await revokeMembershipGrant(admin.id, coveredGrantId!, 'incorrect grant')
    await expect(getTestMembershipGrant(coveredGrantId!)).resolves.toMatchObject({
      activation_ended_at: expect.any(Date),
      revoked_by_id: admin.id,
    })
    await expect(getMembershipByUserId(user.id)).resolves.toMatchObject({
      id: family.id,
      status: 'active',
    })
  })
  it('accepts a new grant when both family coverage and the covered grant have elapsed', async () => {
    const { admin, user, sku, family, coveredGrantId } = await coverGrantWithFamilyAccess('elapsed')
    await updateTestMembershipExpiresAtRelativeToDatabaseNow(family.id, -60_000)
    await expect(grantMembership(admin.id, user.id, 'plus', sku.id, 30)).resolves.toMatchObject({
      grantId: expect.any(String),
    })
    await expect(getTestMembershipGrant(coveredGrantId!)).resolves.toMatchObject({
      activation_ended_at: expect.any(Date),
      source_expired_at: expect.any(Date),
      revoked_at: null,
    })
  })

  it('requires staff to revoke an unspent covered grant after family coverage lapses', async () => {
    const { admin, user, sku, family, coveredGrantId } =
      await coverGrantWithFamilyAccess('remaining')
    const issue = () => grantMembership(admin.id, user.id, 'plus', sku.id, 30)
    const conflict = { statusCode: 409, code: 'MEMBERSHIP_GRANT_CONFLICT' }
    await expect(issue()).rejects.toMatchObject(conflict)
    await updateTestMembershipExpiresAtRelativeToDatabaseNow(family.id, -60_000)
    await expect(issue()).rejects.toMatchObject({
      ...conflict,
      details: { kind: 'staff_grant', grant_id: coveredGrantId },
    })
    await expect(getTestMembershipGrant(coveredGrantId!)).resolves.toMatchObject({
      activation_ended_at: null,
      revoked_at: null,
    })
    await expect(getTestGrantQueue(user.id)).resolves.toMatchObject({ grant_ids: [coveredGrantId] })
    await expect(
      revokeMembershipGrant(admin.id, coveredGrantId!, 'replace grant'),
    ).resolves.toMatchObject({
      grantId: coveredGrantId,
      alreadyRevoked: false,
    })
    await expect(getTestMembershipGrant(coveredGrantId!)).resolves.toMatchObject({
      activation_ended_at: expect.any(Date),
      revoked_by_id: admin.id,
    })
    const replacement = await issue()
    await expect(getTestGrantQueue(user.id)).resolves.toMatchObject({
      active_grant_ids: [replacement.grantId],
      open_activation_count: 1,
    })
  })

  it('refuses the grant without replacing the paid projection', async () => {
    const admin = await createTestUser({ administrator: true })
    const user = await createTestUser()
    const directSku = await createTestSku({ plan: 'plus' })
    const direct = await createMembership({
      userId: user.id,
      plan: 'plus',
      skuId: directSku.id,
      expiresAt: new Date('2020-01-01T00:00:00.000Z'),
      stripeSubscriptionId: `sub_direct_${randomUUID()}`,
    })
    const grantSku = await createTestSku({ plan: 'pro' })

    await expect(grantMembership(admin.id, user.id, 'pro', grantSku.id, 30)).rejects.toMatchObject({
      statusCode: 409,
      code: 'MEMBERSHIP_GRANT_CONFLICT',
    })
    await expect(getMembershipByUserId(user.id)).resolves.toMatchObject({
      id: direct.id,
      plan: 'plus',
      status: 'active',
    })
    await expect(getTestMembershipRaw(direct.id)).resolves.toMatchObject({ expired_at: null })
    await expect(getTestGrantQueue(user.id)).resolves.toMatchObject({
      grant_ids: null,
      open_activation_count: 0,
    })
  })
})
