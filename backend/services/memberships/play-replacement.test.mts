import { randomUUID } from 'node:crypto'
import { describe, it, expect, onTestFinished, vi } from 'vitest'
import {
  createTestNativeMembershipProviderProduct,
  createTestSku,
  createTestUnprojectedProviderObservation,
  createTestUser,
  retireTestMembershipProviderProduct,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { membershipBillingControls } from './purchase-controls.mts'
import { projectVerifiedProviderMembershipObservation } from './provider-observation-projection.mts'
import { createMembershipPurchaseIntent } from './purchase-intents.mts'
import { updateMembershipFromEvent } from './update.mts'

async function product(
  plan: 'plus' | 'pro',
  applicationId = process.env['GOOGLE_PLAY_APPLICATION_ID']!,
) {
  const sku = await createTestSku({ plan })
  const productId = `fixture.${plan}.${randomUUID()}`
  const mapping = await createTestNativeMembershipProviderProduct({
    membershipProductId: sku.id,
    provider: 'google_play',
    environment: 'test',
    applicationId,
    providerProductId: productId,
    basePlanId: 'monthly',
  })
  return { sku, productId, mapping, applicationId }
}

async function fixture(plan: 'plus' | 'pro') {
  onTestFinished(
    overrideDynamicConfigFieldsForTest(membershipBillingControls, { google_play_enabled: true }),
  )
  vi.stubEnv('GOOGLE_PLAY_APPLICATION_ID', `fixture.${randomUUID()}`)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const user = await createTestUser()
  const target = await product(plan)
  const input = {
    provider: 'google_play' as const,
    userId: user.id,
    productId: target.sku.id,
    idempotencyKey: randomUUID(),
  }
  return { user, target, input }
}
async function project(userId: string, current: Awaited<ReturnType<typeof product>>) {
  const observation = await createTestUnprojectedProviderObservation({
    applicationId: current.applicationId,
    environment: 'test',
    membershipProductId: current.sku.id,
    membershipProviderProductId: current.mapping.id,
    provider: 'google_play',
    sourceKind: 'direct',
    userId,
  })
  const result = await projectVerifiedProviderMembershipObservation({
    userId,
    membershipProviderObservationId: observation.membershipProviderObservationId,
  })
  if (!result.membershipId) throw new Error('Expected a direct Play membership')
  return result.membershipId
}
describe('Play replacement admission', () => {
  it('does not suggest replacing anything for a new subscriber', async () => {
    const { input } = await fixture('plus')
    expect((await createMembershipPurchaseIntent(input)).launch).toMatchObject({
      previous_product_id: null,
      replacement_mode: null,
    })
  })
  it.each([
    { from: 'plus', to: 'pro', mode: 'with_time_proration' },
    { from: 'pro', to: 'plus', mode: 'deferred' },
  ] as const)(
    'binds $mode across cancellation and catalog retirement',
    async ({ from, to, mode }) => {
      const { user, input, target } = await fixture(to)
      const current = await product(from)
      const membershipId = await project(user.id, current)
      const intent = await createMembershipPurchaseIntent(input)
      expect(intent.product_id).toBe(target.sku.id)
      expect(intent.launch).toEqual({
        kind: 'google_play',
        product_id: target.productId,
        previous_product_id: current.productId,
        replacement_mode: mode,
        base_plan_id: 'monthly',
        offer_id: null,
        obfuscated_account_id: expect.any(String),
      })
      await updateMembershipFromEvent({ membershipId, status: 'cancelled' }, async () => false)
      await retireTestMembershipProviderProduct(target.mapping.id)
      expect(await createMembershipPurchaseIntent(input)).toEqual({ ...intent, replayed: true })
    },
  )
  it.each([
    { plan: 'plus', app: undefined },
    { plan: 'pro', app: 'other.app' },
  ] as const)('rejects unsupported $plan from $app', async ({ plan, app }) => {
    const { user, input, target } = await fixture('plus')
    await project(user.id, plan === 'plus' ? target : await product(plan, app))
    await expect(createMembershipPurchaseIntent(input)).rejects.toMatchObject({ status: 409 })
  })
  it('does not guess between active target mappings', async () => {
    const { input, target } = await fixture('plus')
    await createTestNativeMembershipProviderProduct({
      membershipProductId: target.sku.id,
      provider: 'google_play',
      environment: 'test',
      applicationId: target.applicationId,
      providerProductId: randomUUID(),
    })
    await expect(createMembershipPurchaseIntent(input)).rejects.toMatchObject({ status: 400 })
  })
})
