import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as membershipProviders from '@voucha/config/membership-providers'
import { membershipBillingControls } from '@services/memberships/purchase-controls'
import {
  createTestMembership,
  lapseTestMembershipPurchaseIntent,
  retireTestMembershipProviderProduct,
} from '@voucha/test-helpers'
import { countTestResumeKey } from '@voucha/test-helpers/entities/memberships/purchase-intents'
import { setupCheckoutMember } from '@voucha/test-helpers/checkout-member'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'

describe('subscribing again after leaving Stripe checkout', () => {
  let restoreControls: () => void
  beforeEach(() => {
    vi.restoreAllMocks()
    restoreControls = overrideDynamicConfigFieldsForTest(membershipBillingControls, {
      stripe_enabled: true,
    })
  })
  afterEach(() => {
    restoreControls()
    vi.restoreAllMocks()
  })

  it('continues the open checkout for the same plan', async () => {
    const member = await setupCheckoutMember()
    const first = await member.startCheckout(randomUUID()).expect(201)

    const again = await member.startCheckout(randomUUID()).expect(200)

    expect(again.body.purchase_intent).toEqual({ ...first.body.purchase_intent, replayed: true })
    expect(member.createCheckoutSession).toHaveBeenCalledOnce()
    expect(member.expireCheckoutSession).not.toHaveBeenCalled()
  })

  it('preserves Plus on a delayed retry of a Pro resume key', async () => {
    const member = await setupCheckoutMember()
    const first = await member.startCheckout(randomUUID()).expect(201)
    const resumeKey = randomUUID()
    const resumed = await member.startCheckout(resumeKey).expect(200)
    expect(resumed.body.purchase_intent.id).toBe(first.body.purchase_intent.id)
    const plusKey = randomUUID()
    const plus = await member.startCheckout(plusKey, member.plus.id).expect(201)
    const plusUrl = plus.body.purchase_intent.launch.checkout_url

    await member.startCheckout(resumeKey).expect(409)

    await member.startCheckout(plusKey, member.plus.id).expect(200)
    expect(member.payableCheckouts()).toEqual([[new URL(plusUrl).pathname.slice(1), 'open']])
    expect(member.createCheckoutSession).toHaveBeenCalledTimes(2)
  })

  it('refuses a resume key for a different product', async () => {
    const member = await setupCheckoutMember()
    await member.startCheckout(randomUUID()).expect(201)
    const key = randomUUID()
    await member.startCheckout(key).expect(200)

    const reuse = await member.startCheckout(key, member.plus.id).expect(409)

    expect(reuse.body.code).toBe('IDEMPOTENCY_KEY_REUSED')
    expect(member.expireCheckoutSession).not.toHaveBeenCalled()
  })

  it('replays the resumed intent after the launch window ends', async () => {
    const member = await setupCheckoutMember()
    const first = await member.startCheckout(randomUUID()).expect(201)
    const key = randomUUID()
    const resumed = await member.startCheckout(key).expect(200)
    await lapseTestMembershipPurchaseIntent(first.body.purchase_intent.id)

    const retry = await member.startCheckout(key).expect(200)

    expect(retry.body.purchase_intent).toEqual(resumed.body.purchase_intent)
    expect(member.createCheckoutSession).toHaveBeenCalledOnce()
  })

  it('scopes a resume key to the member who used it', async () => {
    const member = await setupCheckoutMember()
    const key = randomUUID()
    await member.startCheckout(randomUUID()).expect(201)
    await member.startCheckout(key).expect(200)

    const other = await setupCheckoutMember()
    const started = await other.startCheckout(key, other.plus.id).expect(201)

    expect(started.body.purchase_intent.product_id).toBe(other.plus.id)
  })

  it('stores a simultaneous resume once', async () => {
    const member = await setupCheckoutMember()
    const first = await member.startCheckout(randomUUID()).expect(201)
    const id = first.body.purchase_intent.id
    const key = randomUUID()
    const responses = await Promise.all([member.startCheckout(key), member.startCheckout(key)])

    for (const response of responses) {
      expect(response.status).toBe(200)
      expect(response.body.purchase_intent.id).toBe(id)
    }
    expect(await countTestResumeKey(id, key)).toBe(1)
    expect(member.createCheckoutSession).toHaveBeenCalledOnce()
  })

  it('refuses a resume if a switch closed the checkout before the key could be saved', async () => {
    const member = await setupCheckoutMember()
    const first = await member.startCheckout(randomUUID()).expect(201)
    const key = randomUUID()
    const plus = randomUUID()
    const retrieve = member.retrieveCheckoutSession.getMockImplementation()!
    member.retrieveCheckoutSession.mockImplementationOnce(async (...args) => {
      const snapshot = await retrieve(...args)
      await member.startCheckout(plus, member.plus.id).expect(201)
      return snapshot
    })
    await member.startCheckout(key).expect(409)
    expect(await countTestResumeKey(first.body.purchase_intent.id, key)).toBe(0)
    await member.startCheckout(plus, member.plus.id).expect(200)
    expect(member.createCheckoutSession).toHaveBeenCalledTimes(2)
  })

  it.each(['open', 'failed'])(
    'rejects a retired price when the first checkout was %s',
    async state => {
      // The newest price wins within a product and application. Keep this price private
      // so a parallel checkout cannot bind it before we retire it.
      const applicationId = `voucha-web-test-${randomUUID()}`
      const { getMembershipProviderContext } = membershipProviders
      vi.spyOn(membershipProviders, 'getMembershipProviderContext').mockImplementation(provider => {
        const context = getMembershipProviderContext(provider)
        return provider === 'stripe' ? { ...context, applicationId } : context
      })
      const member = await setupCheckoutMember()
      const firstKey = randomUUID()
      if (state === 'failed')
        member.createCheckoutSession.mockRejectedValueOnce(new Error('Stripe is unavailable'))
      await member.startCheckout(firstKey).expect(state === 'failed' ? 500 : 201)
      const resume = randomUUID()
      if (state === 'open') await member.startCheckout(resume).expect(200)
      member.retrieveCheckoutSession.mockClear()
      await retireTestMembershipProviderProduct(member.pro.membership_provider_product_id)

      await member.startCheckout(randomUUID()).expect(400)
      await member.startCheckout(firstKey).expect(400)
      if (state === 'open') await member.startCheckout(resume).expect(400)

      expect(member.retrieveCheckoutSession).not.toHaveBeenCalled()
      expect(member.expireCheckoutSession).not.toHaveBeenCalled()
      expect(member.createCheckoutSession).toHaveBeenCalledOnce()
    },
  )

  it('closes the open checkout and starts a new one for a different plan', async () => {
    const member = await setupCheckoutMember()
    const firstKey = randomUUID()
    const pro = await member.startCheckout(firstKey).expect(201)

    const plus = await member.startCheckout(randomUUID(), member.plus.id).expect(201)

    expect(plus.body.purchase_intent).toMatchObject({
      product_id: member.plus.id,
      replayed: false,
    })
    expect(plus.body.purchase_intent.launch).not.toEqual(pro.body.purchase_intent.launch)
    expect(member.payableCheckouts()).toHaveLength(1)
    // A late retry of the first request must not lead to the closed checkout.
    await member.startCheckout(firstKey).expect(409)
    // The member can change their mind again.
    await member.startCheckout(randomUUID()).expect(201)
    expect(member.payableCheckouts()).toHaveLength(1)
  })

  it.each(['same', 'different'])(
    'refuses the %s plan when the open checkout was just paid',
    async choice => {
      const member = await setupCheckoutMember()
      const first = await member.startCheckout(randomUUID()).expect(201)
      member.setCheckoutStatus(first.body.purchase_intent.launch.checkout_url, 'complete')

      const key = randomUUID()
      const again = await member
        .startCheckout(key, choice === 'same' ? member.pro.id : member.plus.id)
        .expect(409)

      expect(await countTestResumeKey(first.body.purchase_intent.id, key)).toBe(0)
      expect(again.body).toMatchObject({ code: 'CONFLICT', eligible_at: expect.any(String) })
      expect(member.createCheckoutSession).toHaveBeenCalledOnce()
    },
  )

  it('refuses before asking Stripe once the paid membership is active', async () => {
    const member = await setupCheckoutMember()
    await member.startCheckout(randomUUID()).expect(201)
    await createTestMembership({
      user_id: member.user.id,
      plan: 'pro',
      stripe_customer_id: `cus_${randomUUID()}`,
    })

    const again = await member.startCheckout(randomUUID()).expect(409)

    expect(again.body.management).toEqual({ provider: 'stripe', destination: 'billing_portal' })
    expect(member.retrieveCheckoutSession).not.toHaveBeenCalled()
  })

  it('starts a new checkout when the open one expired at Stripe', async () => {
    const member = await setupCheckoutMember()
    const first = await member.startCheckout(randomUUID()).expect(201)
    member.setCheckoutStatus(first.body.purchase_intent.launch.checkout_url, 'expired')

    const again = await member.startCheckout(randomUUID()).expect(201)

    expect(again.body.purchase_intent.id).not.toBe(first.body.purchase_intent.id)
  })

  it('starts a new checkout after the window has ended', async () => {
    const member = await setupCheckoutMember()
    const first = await member.startCheckout(randomUUID()).expect(201)
    await lapseTestMembershipPurchaseIntent(first.body.purchase_intent.id)

    await member.startCheckout(randomUUID()).expect(201)

    expect(member.retrieveCheckoutSession).not.toHaveBeenCalled()
  })

  it('opens the checkout that the first request failed to open', async () => {
    const member = await setupCheckoutMember()
    member.createCheckoutSession.mockRejectedValueOnce(new Error('Stripe is unavailable'))
    await member.startCheckout(randomUUID()).expect(500)

    await member.startCheckout(randomUUID(), member.plus.id).expect(409)
    const again = await member.startCheckout(randomUUID()).expect(200)

    expect(again.body.purchase_intent.launch.kind).toBe('stripe_checkout')
    expect(member.payableCheckouts()).toHaveLength(1)
  })

  it('keeps the open checkout when the other product is not on sale', async () => {
    const member = await setupCheckoutMember()
    await member.startCheckout(randomUUID()).expect(201)

    await member.startCheckout(randomUUID(), randomUUID()).expect(400)

    expect(member.payableCheckouts()).toHaveLength(1)
  })

  it('keeps the open checkout when Stripe does not close it', async () => {
    const member = await setupCheckoutMember()
    await member.startCheckout(randomUUID()).expect(201)
    member.expireCheckoutSession.mockRejectedValueOnce(new Error('Stripe is unavailable'))

    await member.startCheckout(randomUUID(), member.plus.id).expect(500)

    expect(member.createCheckoutSession).toHaveBeenCalledOnce()
    await member.startCheckout(randomUUID()).expect(200)
  })

  it('leaves one payable checkout when another start wins the freed window', async () => {
    const member = await setupCheckoutMember()
    await member.startCheckout(randomUUID()).expect(201)
    const restore = runBeforePostgresStatementForTest(
      'createMembershipPurchaseIntent.insert',
      async () => {
        await member.startCheckout(randomUUID()).expect(201)
      },
    )

    const plus = await member.startCheckout(randomUUID(), member.plus.id)
    restore()

    expect(plus.status).toBe(409)
    expect(member.payableCheckouts()).toHaveLength(1)
  })
})
