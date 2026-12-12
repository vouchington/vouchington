import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestFamilyMembership } from '@voucha/test-helpers/entities/memberships/family'
import { seedRevenueWindow } from '@voucha/test-helpers/entities/memberships/revenue'
import { attachTestStripeProductionProviderObservation } from '@voucha/test-helpers/entities/memberships/provider-observations'
import {
  createTestMembership,
  createTestSku,
  rejectTestMembershipProviderEvidence,
} from '@voucha/test-helpers/entities/memberships'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { getRevenue } from './get-revenue.mts'

describe('getRevenue', () => {
  it('counts only changes inside the requested window', async () => {
    const user = await createTestUser()
    const membership = await createTestMembership({ user_id: user.id })
    const scope = { userIds: [user.id] }
    const start = new Date(Date.now() - 86_400_000)
    await seedRevenueWindow(membership.id, user.id)

    expect(await getRevenue(start, scope)).toMatchObject({
      upgrades: 0,
      downgrades: 1,
      cancellations: 1,
      churn_rate: 0.5,
    })
    expect((await getRevenue(new Date(0), scope)).upgrades).toBe(1)
  })

  it.each(['past_due', 'paused', 'cancelled', 'expired'] as const)(
    'excludes a %s direct membership from active count, MRR and churn denominator',
    async status => {
      const user = await createTestUser()
      const applicationId = `revenue-direct-${randomUUID()}`
      const sku = await createTestSku({
        plan: 'plus',
        interval: 'monthly',
        price_minor_units: 731,
        provider_application_id: applicationId,
      })
      const membership = await createTestMembership({
        user_id: user.id,
        status,
        plan: 'plus',
        sku_id: sku.id,
        stripe_subscription_id: `sub_revenue_${randomUUID()}`,
        provider_environment: 'production',
        provider_application_id: applicationId,
      })
      await attachTestStripeProductionProviderObservation({
        membership_id: membership.id,
        membership_provider_product_id: sku.membership_provider_product_id,
      })
      await seedRevenueWindow(membership.id, user.id)

      const result = await getRevenue(new Date(0), { userIds: [user.id] }, { applicationId })
      expect(result).toMatchObject({
        active_memberships: 0,
        mrr_by_currency: [],
        cancellations: 1,
        churn_rate: 1,
      })
    },
  )

  it.each(['lapsed source', 'rejected evidence'])(
    'excludes a family membership with %s from active count, MRR and churn denominator',
    async reason => {
      const user = await createTestUser()
      const applicationId = `revenue-family-${randomUUID()}`
      const sku = await createTestSku({
        plan: 'plus',
        interval: 'monthly',
        provider_application_id: applicationId,
      })
      const now = Date.now()
      const family = await createTestFamilyMembership({
        applicationId,
        effectiveAt: new Date(now - 2 * 86_400_000),
        expiresAt: new Date(now + 86_400_000),
        sourceExpiresAt:
          reason === 'lapsed source' ? new Date(now - 86_400_000) : new Date(now + 86_400_000),
        membershipProductId: sku.id,
        membershipProviderProductId: sku.membership_provider_product_id,
        userId: user.id,
      })
      if (reason === 'rejected evidence') await rejectTestMembershipProviderEvidence(family.id)
      await seedRevenueWindow(family.id, user.id)

      const result = await getRevenue(new Date(0), { userIds: [user.id] }, { applicationId })
      expect(result).toMatchObject({
        active_memberships: 0,
        mrr_by_currency: [],
        cancellations: 1,
        churn_rate: 1,
      })
    },
  )

  it('uses the provider observation, not a newer catalog SKU, for MRR', async () => {
    const user = await createTestUser()
    const applicationId = `revenue-observation-${randomUUID()}`
    const observedSku = await createTestSku({
      plan: 'plus',
      interval: 'monthly',
      price_minor_units: 731,
      provider_application_id: applicationId,
    })
    const scope = { userIds: [user.id] }
    const context = { applicationId }
    const before = await getRevenue(new Date(0), scope, context)
    const membership = await createTestMembership({
      user_id: user.id,
      plan: 'plus',
      sku_id: observedSku.id,
      stripe_subscription_id: `sub_observed_revenue_${randomUUID()}`,
      provider_environment: 'production',
      provider_application_id: applicationId,
    })
    await attachTestStripeProductionProviderObservation({
      membership_id: membership.id,
      membership_provider_product_id: observedSku.membership_provider_product_id,
    })
    await createTestSku({
      plan: 'plus',
      interval: 'monthly',
      price_minor_units: 10_731,
      provider_application_id: applicationId,
    })
    const result = await getRevenue(new Date(0), scope, context)

    const usdBefore = before.mrr_by_currency.find(row => row.currency === 'usd')?.amount ?? '0'
    const usdAfter = result.mrr_by_currency.find(row => row.currency === 'usd')?.amount ?? '0'
    expect(BigInt(usdAfter) - BigInt(usdBefore)).toBe(7_310_000n)
  })

  it('counts a family membership without adding MRR', async () => {
    const familyUser = await createTestUser()
    const applicationId = `revenue-family-${randomUUID()}`
    const familySku = await createTestSku({
      plan: 'plus',
      interval: 'monthly',
      provider_application_id: applicationId,
    })
    const scope = { userIds: [familyUser.id] }
    const context = { applicationId }
    const before = await getRevenue(new Date(0), scope, context)
    await createTestFamilyMembership({
      applicationId,
      expiresAt: new Date(Date.now() + 86_400_000),
      membershipProductId: familySku.id,
      membershipProviderProductId: familySku.membership_provider_product_id,
      userId: familyUser.id,
    })
    const after = await getRevenue(new Date(0), scope, context)

    expect(after.active_memberships).toBe(before.active_memberships + 1)
    expect(after.memberships_by_tier.plus).toBe((before.memberships_by_tier.plus ?? 0) + 1)
    expect(after.mrr_by_currency).toEqual(before.mrr_by_currency)
  })
})
