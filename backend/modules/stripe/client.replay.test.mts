import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProviderReplay } from '@vouchington/server-utils/provider-replay'
import {
  STRIPE_REPLAY_SECRET_KEY,
  loadStripeFixture,
  stripeFormBody,
} from '../../test-helpers/stripe-replay.mts'

// The recorded Stripe response is served through the `fetch` that `getStripeClient()` asks the
// egress transport for, so the real Stripe SDK serializes the request and parses actual wire
// bytes.
const replay = createProviderReplay()

describe('getStripeClient against recorded Stripe responses', () => {
  beforeEach(() => {
    replay.reset()
    vi.stubEnv('STRIPE_SECRET_KEY', STRIPE_REPLAY_SECRET_KEY)
    // A fresh module graph reads the stubbed key and starts without a module-level client.
    vi.resetModules()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('sends SDK traffic through the stripe-enabled transport, authenticated with the configured key', async () => {
    const { apiEgressProxyTransport } = await import('@modules/api-egress-proxy')
    const getRoutedFetch = vi
      .spyOn(apiEgressProxyTransport, 'getRoutedFetch')
      .mockReturnValue(replay.fetch)
    const { getStripeClient } = await import('./client.mts')
    replay.respondWith(loadStripeFixture('balance.http'))

    const client = getStripeClient()
    const balance = await client.balance.retrieve()

    expect(balance).toMatchObject({
      object: 'balance',
      livemode: false,
      available: [{ amount: 4210, currency: 'usd' }],
    })
    // The provider key lets a DynamicConfig change reroute Stripe through the egress proxy.
    expect(getRoutedFetch).toHaveBeenCalledExactlyOnceWith('stripe_enabled')
    expect(replay.requests).toHaveLength(1)
    expect(replay.requests[0]).toMatchObject({
      method: 'GET',
      headers: { authorization: `Bearer ${STRIPE_REPLAY_SECRET_KEY}` },
    })
    // One module-level client: later calls neither rebuild it nor pick a transport again.
    expect(getStripeClient()).toBe(client)
    expect(getRoutedFetch).toHaveBeenCalledOnce()
    replay.assertDrained()
  })

  it('routes checkout and billing portal operations through the configured egress client', async () => {
    const { apiEgressProxyTransport } = await import('@modules/api-egress-proxy')
    const getRoutedFetch = vi
      .spyOn(apiEgressProxyTransport, 'getRoutedFetch')
      .mockReturnValue(replay.fetch)
    const { createCheckoutSession, createOneTimeCheckoutSession, expireCheckoutSession } =
      await import('./checkout.mts')
    const { createBillingPortalSession } = await import('./portal.mts')
    const providerError = loadStripeFixture('price-create-parameter-missing-400.http')
    replay.respondWith(providerError, providerError, providerError, providerError)

    const successUrl = 'https://voucha.ai/my/membership?checkout=success'

    // A recorded provider rejection exercises our transport and error propagation without
    // duplicating the published package's request-builder or response-parser test matrix.
    await expect(
      createCheckoutSession({
        customerId: 'cus_replay',
        priceId: 'price_replay',
        successUrl,
        cancelUrl: 'https://voucha.ai/my/membership',
        metadata: { user_id: 'user_replay' },
        idempotencyKey: 'subscription-checkout',
      }),
    ).rejects.toMatchObject({ code: 'parameter_missing', requestId: 'req_replay_fixture' })
    await expect(
      createOneTimeCheckoutSession({
        customerId: 'cus_replay',
        priceAmountMinorUnits: 500,
        currency: 'usd',
        productName: 'Vouchington Plus',
        successUrl: 'https://voucha.ai/my/membership',
        cancelUrl: 'https://voucha.ai/my/membership',
        metadata: { user_id: 'user_replay' },
        idempotencyKey: 'one-time-checkout',
      }),
    ).rejects.toMatchObject({ code: 'parameter_missing', requestId: 'req_replay_fixture' })
    await expect(
      createBillingPortalSession('cus_replay', 'https://voucha.ai/my/membership', 'billing-portal'),
    ).rejects.toMatchObject({ code: 'parameter_missing', requestId: 'req_replay_fixture' })
    await expect(expireCheckoutSession('cs_replay')).rejects.toMatchObject({
      code: 'parameter_missing',
      requestId: 'req_replay_fixture',
    })

    expect(
      replay.requests.map(request => ({
        method: request.method,
        path: new URL(request.url).pathname,
        key: request.headers['idempotency-key'],
        authorization: request.headers.authorization,
      })),
    ).toEqual([
      {
        method: 'POST',
        path: '/v1/checkout/sessions',
        key: 'subscription-checkout',
        authorization: `Bearer ${STRIPE_REPLAY_SECRET_KEY}`,
      },
      {
        method: 'POST',
        path: '/v1/checkout/sessions',
        key: 'one-time-checkout',
        authorization: `Bearer ${STRIPE_REPLAY_SECRET_KEY}`,
      },
      {
        method: 'POST',
        path: '/v1/billing_portal/sessions',
        key: 'billing-portal',
        authorization: `Bearer ${STRIPE_REPLAY_SECRET_KEY}`,
      },
      {
        method: 'POST',
        path: '/v1/checkout/sessions/cs_replay/expire',
        // The SDK makes a key for its own network retries.
        key: expect.any(String),
        authorization: `Bearer ${STRIPE_REPLAY_SECRET_KEY}`,
      },
    ])
    const [subscriptionCheckout] = replay.requests
    if (!subscriptionCheckout) throw new Error('Stripe subscription checkout was not requested')
    expect(stripeFormBody(subscriptionCheckout).get('success_url')).toBe(successUrl)
    expect(getRoutedFetch).toHaveBeenCalledExactlyOnceWith('stripe_enabled')
    replay.assertDrained()
  })
})
